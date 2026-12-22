import { applyCommand } from '../shared/commands'
import type { CommandReply, CommandRequest, LoadReply, PickTargets } from '../shared/protocol'
import type { GitlabItem } from '../shared/gitlab'
import { resolveLang, setLang, t } from '../shared/i18n'
import type { BoardData } from '../shared/types'
import type { SaveKind } from './board-budget'
import { BoardState } from './board-state'
import { defaultBoard, notLoaded, type BoardStore } from './board-store'
import type { DescriptionOrder } from './description-store'
import { errorText } from './error-text'
import type { HostPort } from './host-port'
import { IssueImport, type ImportReply } from './issue-import'
import { cardNotFound, describeNotice, stopping, unexpected } from './notices'
import type { AgentStatusEvent, WorkspaceRemovedEvent } from './orca-worker'
import { pickTargets } from './pick-targets'
import { RequestError } from './request-input'
import { openRun, type OpenReply } from './run-open'
import { RunQueue } from './run-queue'
import { failure, type Failure } from './storage-port'
import type { SystemPort } from './system-port'

export type ServiceDeps = {
  store: BoardStore
  host: HostPort
  system: SystemPort
  // Called with the new revision after every change that reached storage.
  changed: (revision: number) => void
  log: (message: string) => void
  now?: () => number
  newId?: () => string
  // How long Orca gets to answer the questions that check runs against what it lists.
  snapshotMs?: number
  // This worker's life (see `LoadReply`); a new random one when left out.
  epoch?: string
}

const countOf = (data: BoardData): number =>
  data.cards.length +
  data.columns.length +
  data.columns.reduce((total, column) => total + column.rules.length, 0)

// How much room a command's result may use: more cards, columns, rules or queued runs is an
// `add`, anything else an `edit`. (Dismissing a run needs no more: the run is finished, so a board
// past its soft budget drops it at once.)
function saveKind(before: BoardData, after: BoardData, queued: number): SaveKind {
  return countOf(after) > countOf(before) || queued > 0 ? 'add' : 'edit'
}

// The worker's one owner of the board: it answers the panel, applies Orca's events and keeps the
// queue going. Every change runs one at a time (see `BoardState`).
export class BoardService {
  readonly #store: BoardStore
  readonly #host: HostPort
  readonly #system: SystemPort
  readonly #log: (message: string) => void
  readonly #now: () => number
  readonly #newId: () => string
  readonly #state: BoardState
  readonly #runs: RunQueue
  readonly #imports: IssueImport
  readonly #epoch: string
  #starting: Promise<boolean> | undefined
  #loaded = false
  #newerVersion = false

  constructor(deps: ServiceDeps) {
    this.#store = deps.store
    this.#host = deps.host
    this.#system = deps.system
    this.#log = deps.log
    this.#now = deps.now ?? Date.now
    this.#newId = deps.newId ?? (() => crypto.randomUUID())
    this.#epoch = deps.epoch ?? crypto.randomUUID()
    this.#state = new BoardState(deps.store, deps.changed, deps.log)
    this.#runs = new RunQueue(this.#state, { ...deps, now: this.#now })
    this.#imports = new IssueImport({
      state: this.#state,
      store: deps.store,
      now: this.#now,
      newId: this.#newId,
      log: deps.log
    })
  }

  // Loads the board, checks the runs against what Orca lists, then starts what is queued. Every
  // other method waits for it. It never rejects; while the board cannot be read nothing is
  // written, `load` rejects, and the next call tries again.
  start(): Promise<boolean> {
    this.#starting ??= this.#state
      .serial(() => this.#startUp())
      .catch((error: unknown) => {
        this.#log(`The board did not start: ${errorText(error)}`)
        return false
      })
      .then((loaded) => {
        if (loaded) {
          this.#runs.pump()
        } else {
          this.#starting = undefined
        }
        return loaded
      })
    return this.#starting
  }

  async #startUp(): Promise<boolean> {
    if (this.#loaded) {
      return true
    }
    const state = this.#state
    const loaded = await this.#store.load()
    if (!loaded.ok) {
      state.readOnly = loaded.error
      this.#log(loaded.detail ?? loaded.error)
      return false
    }
    this.#loaded = true
    state.data = loaded.data
    state.notices = loaded.notice ? [describeNotice(loaded.notice)] : []
    if (loaded.readOnly) {
      this.#newerVersion = loaded.notice?.kind === 'newer-version'
      state.readOnly = state.notices[0] ?? t('service.readOnly')
      return true
    }
    state.readOnly = undefined
    if (loaded.notice?.kind === 'runs-dropped') {
      // Stored without them at once: the worker may stop when idle, and the next one would read
      // them, and say so, again.
      await state.commit(state.data)
    }
    const scanned = await this.#store.scanDescriptions(state.data)
    if (!scanned.ok) {
      this.#log(scanned.detail ?? scanned.error)
    }
    await this.#runs.reconcile()
    return true
  }

  // Rejects while the board has never been read, with the reason: the panel then says it could not
  // be loaded and offers to try again, where an empty board would look like lost cards.
  async load(locale?: string): Promise<LoadReply> {
    if (locale !== undefined) {
      setLang(resolveLang(locale))
    }
    if (!(await this.start())) {
      throw new RequestError('action_failed', this.#state.readOnly ?? notLoaded())
    }
    await this.#localizeNewBoard()
    // Runs that ended without a word (a terminal closed) are noticed when the panel opens.
    this.#runs.refresh()
    const { data, readOnly, notices } = this.#state
    return {
      data,
      readOnly: readOnly !== undefined,
      newerVersion: this.#newerVersion,
      notices: [...notices],
      epoch: this.#epoch
    }
  }

  // A board nobody has saved yet was built before the panel said its language: its default
  // columns are named again in it. Saving bumps the revision, so a board in use is never touched.
  #localizeNewBoard(): Promise<void> {
    return this.#state.serial(async () => {
      const state = this.#state
      if (state.data.revision === 0 && state.readOnly === undefined) {
        state.data = defaultBoard()
      }
    })
  }

  // A notice the person has read is not sent again; the reason the board is read-only always is.
  async dismissNotice(notice: string): Promise<void> {
    await this.start()
    const state = this.#state
    state.notices = state.notices.filter((entry) => entry !== notice || entry === state.readOnly)
  }

  async command({ command }: CommandRequest): Promise<CommandReply> {
    await this.start()
    const epoch = this.#epoch
    const refused = (error: string): CommandReply => ({
      ok: false,
      error,
      data: this.#state.data,
      epoch
    })
    try {
      return await this.#state.serial(async () => {
        const state = this.#state
        if (state.stopped) {
          return refused(stopping())
        }
        if (state.readOnly !== undefined) {
          return refused(state.readOnly)
        }
        const before = state.data
        const applied = applyCommand(before, command, { now: this.#now(), newId: this.#newId })
        if (!applied.ok) {
          return refused(applied.error)
        }
        const kind = saveKind(before, applied.data, applied.queued.length)
        const saved = await state.commit(applied.data, kind)
        if (!saved.ok) {
          return refused(saved.error)
        }
        await this.#forgetDescriptions(before, state.data)
        this.#runs.pump()
        return { ok: true, data: state.data, epoch }
      })
    } catch (error) {
      this.#log(`A command failed: ${errorText(error)}`)
      return refused(unexpected())
    }
  }

  // The text of a card that a command removed has nothing left to belong to.
  async #forgetDescriptions(before: BoardData, after: BoardData): Promise<void> {
    const alive = new Set(after.cards.map((card) => card.id))
    for (const card of before.cards.filter((entry) => !alive.has(entry.id))) {
      const removed = await this.#store.deleteDescription(card.id)
      if (!removed.ok) {
        this.#log(removed.detail ?? removed.error)
      }
    }
  }

  async getDescription(cardId: string): Promise<{ ok: true; text: string } | Failure> {
    await this.start()
    if (!this.#loaded) {
      return failure(this.#state.readOnly ?? notLoaded())
    }
    if (!this.#state.data.cards.some((card) => card.id === cardId)) {
      return failure(cardNotFound())
    }
    const read = await this.#store.getDescription(cardId)
    return read.ok ? { ok: true, text: read.text } : read
  }

  // Checked and written inside the chain, so a card deleted a moment earlier is not given a
  // description again. Ordering the saves of one page is the store's.
  async setDescription(
    cardId: string,
    text: string,
    order: DescriptionOrder
  ): Promise<{ ok: true; applied: boolean } | Failure> {
    await this.start()
    try {
      return await this.#state.serial(async () => {
        const state = this.#state
        if (state.readOnly !== undefined) {
          return failure(state.readOnly)
        }
        if (!state.data.cards.some((card) => card.id === cardId)) {
          return failure(cardNotFound())
        }
        return await this.#store.setDescription(cardId, text, order)
      })
    } catch (error) {
      this.#log(`A description was not saved: ${errorText(error)}`)
      return failure(unexpected())
    }
  }

  // Cards for issues, at the foot of a column; they start no rules (see `importCards`).
  async importIssues(
    columnId: string,
    items: readonly GitlabItem[]
  ): Promise<({ ok: true } & ImportReply) | Failure> {
    await this.start()
    try {
      return await this.#imports.run(columnId, items)
    } catch (error) {
      this.#log(`An import failed: ${errorText(error)}`)
      return failure(unexpected())
    }
  }

  async openRun(runId: string): Promise<OpenReply> {
    await this.start()
    return openRun(this.#host, this.#state.data, runId, this.#log)
  }

  pickTargets(): Promise<PickTargets> {
    return pickTargets(this.#host, this.#log, (path) => this.#system.readText(path))
  }

  onAgentStatus(event: AgentStatusEvent): Promise<void> {
    return this.#afterStart(() => this.#runs.onAgentStatus(event))
  }

  onWorkspaceRemoved(event: WorkspaceRemovedEvent): Promise<void> {
    return this.#afterStart(() => this.#runs.onWorkspaceRemoved(event))
  }

  // An event never rejects: it is Orca's, not the panel's, and an unhandled rejection would end
  // the worker.
  async #afterStart(apply: () => Promise<void>): Promise<void> {
    try {
      if (!this.#state.stopped && (await this.start())) {
        await apply()
      }
    } catch (error) {
      this.#log(`An event was not applied: ${errorText(error)}`)
    }
  }

  // Resolves when nothing is queued on the chain and nothing runs in the background.
  idle(): Promise<void> {
    return this.#runs.idle()
  }

  // No new launch starts and later events are ignored; the launches under way still record how
  // they ended.
  async stop(): Promise<void> {
    this.#state.stopped = true
    await this.idle()
  }
}
