import { ORCA_STORAGE } from '../shared/limits'
import type { BoardData } from '../shared/types'
import { bytesOf, fitBoard, type SaveKind } from './board-budget'
import { CURRENT_VERSION, migrateBoard, MIGRATIONS, type Migrations } from './board-migrate'
import { parseBoard } from './board-parse'
import { DESCRIPTION_PREFIX, DescriptionStore, type DescriptionOrder } from './description-store'
import { attempt, failure, type Failure, type StoragePort } from './storage-port'

export type { StoragePort } from './storage-port'

const BOARD_KEY = 'board'
const CORRUPT_PREFIX = 'board.corrupt-'
export const NOT_LOADED = 'The board has not been loaded yet.'
export const NEWER_VERSION =
  'This board was saved by a newer version of the plugin. Update the plugin to open it; until then it is not shown and nothing is changed.'
const UNREADABLE = 'Could not read the saved board. Try again.'
export const BOARD_APPEARED =
  'The saved board could not be read when the plugin started, so nothing was changed. Turn the plugin off and on under Settings → Plugins to open it.'

// What the panel should tell the person about how the board came to be.
export type BoardNotice =
  | { kind: 'newer-version'; version: number }
  // The saved board was damaged and a new one was started. The damaged one is kept under
  // `backupKey`, the only copy there is; it is left out when it would not fit in storage.
  | { kind: 'recovered'; reason: string; backupKey?: string }
  | { kind: 'runs-dropped'; count: number }

export type LoadResult =
  | { ok: true; data: BoardData; readOnly: boolean; notice?: BoardNotice }
  | Failure

export type SaveResult = { ok: true; data: BoardData } | Failure

export type StoreOptions = { now?: () => number; migrations?: Migrations }

// Todo / Doing / Review / Done, with ids that pass the id check.
export const defaultBoard = (): BoardData => ({
  version: CURRENT_VERSION,
  revision: 0,
  columns: [
    { id: 'col-todo', name: 'Todo', rules: [] },
    { id: 'col-doing', name: 'Doing', rules: [] },
    { id: 'col-review', name: 'Review', rules: [] },
    { id: 'col-done', name: 'Done', rules: [] }
  ],
  cards: [],
  runs: []
})

// The only writer of the plugin's storage. Nothing is written until `load` has succeeded, and
// nothing at all when the saved board is newer than this plugin.
export class BoardStore {
  readonly #storage: StoragePort
  readonly #now: () => number
  readonly #migrations: Migrations
  readonly #descriptions: DescriptionStore
  // Why writes are refused right now; undefined when they are allowed.
  #blocked: string | undefined = NOT_LOADED
  #revision = 0
  // A damaged board was replaced this session; its cards' descriptions are kept for now.
  #recovered = false
  // No board was found at load and none has been written since. Orca answers null for a store it
  // cannot read for a moment, so this may be a board that is there: nothing is pruned, and each
  // save looks once more until one is written. That look cannot close the gap between it and
  // Orca's write; only a conditional write in Orca could.
  #fresh = false

  constructor(storage: StoragePort, options: StoreOptions = {}) {
    this.#storage = storage
    this.#now = options.now ?? Date.now
    this.#migrations = options.migrations ?? MIGRATIONS
    this.#descriptions = new DescriptionStore(storage, () => this.#blocked)
  }

  get readOnly(): boolean {
    return this.#blocked !== undefined
  }

  async load(): Promise<LoadResult> {
    this.#blocked = NOT_LOADED
    this.#recovered = false
    this.#fresh = false
    const read = await attempt('read the saved board', () => this.#storage.get(BOARD_KEY))
    if (!read.ok) {
      return read
    }
    const stored = read.value
    if (stored === null || stored === undefined) {
      const listed = await attempt('read the saved board', () => this.#storage.keys())
      if (!listed.ok) {
        return listed
      }
      // The board listed, or descriptions or a damaged copy without it: the board is there but was
      // not readable.
      if (
        listed.value.some(
          (key) =>
            key === BOARD_KEY ||
            key.startsWith(DESCRIPTION_PREFIX) ||
            key.startsWith(CORRUPT_PREFIX)
        )
      ) {
        return failure(UNREADABLE, 'storage answered no board, but other keys of the board exist')
      }
      this.#fresh = true
      this.#open(0)
      return { ok: true, data: defaultBoard(), readOnly: false }
    }
    const migrated = migrateBoard(stored, this.#migrations)
    if (migrated.kind === 'newer') {
      this.#blocked = NEWER_VERSION
      const notice = { kind: 'newer-version', version: migrated.version } as const
      return { ok: true, data: defaultBoard(), readOnly: true, notice }
    }
    const parsed = migrated.kind === 'ready' ? parseBoard(migrated.value) : failure(migrated.error)
    if (!parsed.ok) {
      return this.#recover(stored, parsed.error)
    }
    this.#open(parsed.data.revision)
    const { data, droppedRuns } = parsed
    return droppedRuns > 0
      ? { ok: true, data, readOnly: false, notice: { kind: 'runs-dropped', count: droppedRuns } }
      : { ok: true, data, readOnly: false }
  }

  #open(revision: number): void {
    this.#blocked = undefined
    this.#revision = revision
  }

  // The damaged value is copied aside first, and only that one copy is kept: an older copy goes
  // once the new one is stored. If the copy cannot be written nothing is replaced; one that
  // Orca has no room for (too large for a stored value, or the store is full) is left out, and the
  // notice says so.
  async #recover(stored: unknown, reason: string): Promise<LoadResult> {
    const backupKey = `${CORRUPT_PREFIX}${this.#now()}`
    let kept = bytesOf(stored) <= ORCA_STORAGE.valueBytes
    if (kept) {
      const copied = await attempt('keep a copy of the damaged board', () =>
        this.#storage.set(backupKey, stored)
      )
      if (copied.ok) {
        await this.#dropOldCopies(backupKey)
      } else if (/exceeds/.test(copied.detail ?? '')) {
        // Orca says the store has no room for it.
        kept = false
      } else {
        return copied
      }
    }
    this.#recovered = true
    this.#open(0)
    const saved = await this.save(defaultBoard())
    const data = saved.ok ? saved.data : defaultBoard()
    const notice = kept
      ? ({ kind: 'recovered', reason, backupKey } as const)
      : ({ kind: 'recovered', reason } as const)
    return { ok: true, data, readOnly: false, notice }
  }

  async #dropOldCopies(keep: string): Promise<void> {
    const listed = await attempt('list the saved keys', () => this.#storage.keys())
    for (const key of listed.ok ? listed.value : []) {
      if (key.startsWith(CORRUPT_PREFIX) && key !== keep) {
        await attempt('delete an old copy', () => this.#storage.delete(key))
      }
    }
  }

  // The new revision is the last one written plus one, whatever `data.revision` says, and only
  // counts once the write went through. A board that would not load again is not written; what
  // is written is the parsed board, so a field set to undefined never reaches Orca. Past
  // the soft budget the oldest finished runs are dropped first (see `fitBoard` for what each
  // `kind` of save may use).
  async save(data: BoardData, kind: SaveKind = 'edit'): Promise<SaveResult> {
    if (this.#blocked !== undefined) {
      return failure(this.#blocked)
    }
    const checked = parseBoard(data)
    if (!checked.ok) {
      return failure(`The board was not saved because it is not valid: ${checked.error}`)
    }
    const fitted = fitBoard({ ...checked.data, revision: this.#revision + 1 }, kind)
    if (!fitted.ok) {
      return fitted
    }
    const next = fitted.data
    if (this.#fresh) {
      const again = await attempt('save the board', () => this.#storage.get(BOARD_KEY))
      if (!again.ok) {
        return again
      }
      if (again.value !== null && again.value !== undefined) {
        // Both reads at load were answered as empty: writing now would replace the real board.
        this.#blocked = BOARD_APPEARED
        return failure(BOARD_APPEARED, 'the board was missing at load and is there now')
      }
    }
    const written = await attempt('save the board', () => this.#storage.set(BOARD_KEY, next))
    if (!written.ok) {
      // Orca refuses to write a store it cannot read: the next save looks again.
      return written
    }
    this.#fresh = false
    this.#revision = next.revision
    return { ok: true, data: next }
  }

  getDescription(cardId: string) {
    return this.#descriptions.get(cardId)
  }

  setDescription(cardId: string, text: string, order: DescriptionOrder) {
    return this.#descriptions.set(cardId, text, order)
  }

  deleteDescription(cardId: string) {
    return this.#descriptions.delete(cardId)
  }

  // Reads the size of every description (the total budget needs it) and removes those whose card
  // is gone, except in a session that replaced a damaged board (the copy kept aside still names
  // those cards, and they go at the next start) or that found no board (see `#fresh`).
  scanDescriptions(data: BoardData) {
    return this.#descriptions.scan(data, !this.#recovered && !this.#fresh)
  }
}
