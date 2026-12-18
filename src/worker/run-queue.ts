import { isRuleOn } from '../shared/lookup'
import { isRuleFree } from '../shared/queue'
import type { Run, RunState } from '../shared/types'
import type { BoardState } from './board-state'
import type { BoardStore } from './board-store'
import { errorText } from './error-text'
import type { HostPort } from './host-port'
import { launchQueued, type LauncherDeps } from './launcher'
import { UNVERIFIED_RUNS } from './notices'
import type { AgentStatusEvent, WorkspaceRemovedEvent } from './orca-worker'
import { createRunTracker, type RunTracker } from './run-tracker'
import { isLive } from './run-update'
import { readSnapshot } from './snapshot'

export type RunQueueDeps = {
  store: BoardStore
  host: HostPort
  log: (message: string) => void
  now: () => number
  // How long Orca gets to answer when the live runs are checked against what it lists.
  snapshotMs?: number
}

const SNAPSHOT_MS = 5_000
// Live runs are checked again, when the panel loads, at most this often.
const REFRESH_MS = 30_000

// Everything about runs: the events that move them, the launcher that starts them, and the pump
// that decides which queued run may start. The pump runs outside the chain (a launch can take a
// while) and writes its progress back through it.
export class RunQueue {
  readonly #state: BoardState
  readonly #deps: RunQueueDeps
  readonly #tracker: RunTracker
  readonly #launcher: LauncherDeps
  // The queue passes and the live-run checks that are running.
  readonly #passes = new Set<Promise<void>>()
  #refreshedAt = Number.NEGATIVE_INFINITY
  #refreshing = false

  constructor(state: BoardState, deps: RunQueueDeps) {
    this.#state = state
    this.#deps = deps
    this.#tracker = createRunTracker(deps.now)
    this.#launcher = {
      host: deps.host,
      record: (next, expected) => this.#record(next, expected),
      loadDescription: (cardId) => this.#descriptionText(cardId),
      now: deps.now
    }
  }

  // A run left `launching` by a crash, or `running` in a terminal or workspace that is gone,
  // becomes `unknown`. When Orca cannot say what exists (or does not answer in time), live runs
  // are left as they are, and a run that was `launching` is `unknown` all the same: that needs
  // nothing from Orca. It must run before the first pass: it would take a launch of this session
  // for one left by a crash.
  async reconcile(): Promise<void> {
    const { runs } = this.#state.data
    this.#refreshedAt = this.#deps.now()
    const snapshot = await readSnapshot(this.#deps.host, runs, this.#deps.snapshotMs ?? SNAPSHOT_MS)
    if (snapshot.workspaceIds === null && runs.some(isLive)) {
      this.#state.notices.push(UNVERIFIED_RUNS)
    }
    const reconciled = this.#tracker.reconcile(runs, snapshot)
    if (reconciled !== runs) {
      await this.#state.commit({ ...this.#state.data, runs: reconciled }, 'run')
    }
  }

  // Checks the runs that are live now against what Orca lists, in the background and at most
  // every 30 seconds: a closed terminal sends no event. A run that was not live when the check
  // began is left alone, and so is one that changed meanwhile.
  refresh(): void {
    const now = this.#deps.now()
    const watched = this.#state.data.runs.filter(isLive)
    const idle = !this.#state.stopped && this.#state.readOnly === undefined && !this.#refreshing
    if (!idle || watched.length === 0 || now - this.#refreshedAt < REFRESH_MS) {
      return
    }
    this.#refreshedAt = now
    this.#refreshing = true
    const check: Promise<void> = this.#check(watched)
      .catch((error: unknown) => this.#deps.log(`The runs were not checked: ${errorText(error)}`))
      .finally(() => {
        this.#refreshing = false
        this.#passes.delete(check)
      })
    this.#passes.add(check)
  }

  async #check(watched: Run[]): Promise<void> {
    const snapshot = await readSnapshot(
      this.#deps.host,
      watched,
      this.#deps.snapshotMs ?? SNAPSHOT_MS
    )
    await this.#state.serial(async () => {
      const { data } = this.#state
      if (this.#state.stopped || this.#state.readOnly !== undefined) {
        return
      }
      // Only runs nothing changed while Orca was answering: an event that came meanwhile is newer
      // than the answer, and so is a first report (before it, the terminal was not listed yet).
      const before = new Map(watched.map((run) => [run.id, run]))
      const candidates = data.runs.filter((run) => {
        const seen = before.get(run.id)
        return seen?.updatedAt === run.updatedAt && seen.reported === run.reported && isLive(run)
      })
      const settled = this.#tracker.reconcile(candidates, snapshot)
      if (settled === candidates) {
        return
      }
      const changed = new Map(settled.map((run) => [run.id, run]))
      const runs = data.runs.map((run) => changed.get(run.id) ?? run)
      if ((await this.#state.commit({ ...data, runs }, 'run')).ok) {
        this.pump()
      }
    })
  }

  onAgentStatus(event: AgentStatusEvent): Promise<void> {
    return this.#apply((runs) => this.#tracker.onAgentStatus(runs, event))
  }

  onWorkspaceRemoved(event: WorkspaceRemovedEvent): Promise<void> {
    return this.#apply((runs) => this.#tracker.onWorkspaceRemoved(runs, event))
  }

  // Resolves once the change is stored, not once what it freed has launched.
  #apply(change: (runs: Run[]) => Run[]): Promise<void> {
    return this.#state.serial(async () => {
      const { data } = this.#state
      if (this.#state.stopped || this.#state.readOnly !== undefined) {
        return
      }
      const runs = change(data.runs)
      if (runs !== data.runs && (await this.#state.commit({ ...data, runs }, 'run')).ok) {
        this.pump()
      }
    })
  }

  // The text a launch sends along. One that cannot be read counts as empty: the agent still gets
  // the rule's prompt and the card's title.
  async #descriptionText(cardId: string): Promise<string> {
    const read = await this.#deps.store.getDescription(cardId)
    if (!read.ok) {
      this.#deps.log(read.detail ?? read.error)
    }
    return read.ok ? read.text : ''
  }

  // The launcher's compare-and-set: writes `next` only while the stored run is still in state
  // `expected`, and says whether it did. Starting a run also needs its rule to be on still and
  // free: at most one run of a rule is in flight.
  #record(next: Run, expected: RunState): Promise<boolean> {
    return this.#state.serial(async () => {
      const { data } = this.#state
      const current = data.runs.find((run) => run.id === next.id)
      if (current?.state !== expected || this.#state.readOnly !== undefined) {
        return false
      }
      const mayStart =
        !this.#state.stopped &&
        isRuleOn(data, next.ruleId) &&
        isRuleFree(data, next.ruleId, next.id)
      if (next.state === 'launching' && !mayStart) {
        return false
      }
      const runs = data.runs.map((run) => (run.id === next.id ? next : run))
      if (!(await this.#state.commit({ ...data, runs }, 'run')).ok) {
        return false
      }
      if (next.state === 'running') {
        // Events that came before this launch's result can match the run now.
        const replayed = this.#tracker.flush(this.#state.data.runs)
        if (replayed !== this.#state.data.runs) {
          await this.#state.commit({ ...this.#state.data, runs: replayed }, 'run')
        }
      }
      return true
    })
  }

  // One pass per trigger, all at once: a slow launch in one must not hold up the rest, and two
  // passes cannot start one run twice because `#record` lets only the first through.
  pump(): void {
    if (this.#state.stopped || this.#state.readOnly !== undefined) {
      return
    }
    const pass: Promise<void> = launchQueued(() => this.#state.data, this.#launcher)
      .catch((error: unknown) => this.#deps.log(`The queue stopped: ${errorText(error)}`))
      .finally(() => this.#passes.delete(pass))
    this.#passes.add(pass)
  }

  // Resolves when no pass is running and the chain has nothing queued.
  async idle(): Promise<void> {
    do {
      await Promise.allSettled([...this.#passes])
      await this.#state.settled()
    } while (this.#passes.size > 0)
  }
}
