import { pruneRuns } from '../shared/queue'
import type { BoardData } from '../shared/types'
import type { SaveKind } from './board-budget'
import { defaultBoard, NOT_LOADED, type BoardStore } from './board-store'
import { errorText } from './error-text'
import type { Failure } from './storage-port'

// The board as last stored, and the one promise chain every change to it goes through: a
// command, a run changing state, an event from Orca, a description write. So `save` is never
// called twice at once and no update is built on a board that another is about to replace.
export class BoardState {
  // Empty and read-only until the board loads.
  data: BoardData = defaultBoard()
  // Why every write is refused right now; undefined when writes are allowed.
  readOnly: string | undefined = NOT_LOADED
  notices: string[] = []
  stopped = false
  readonly #store: BoardStore
  readonly #changed: (revision: number) => void
  readonly #log: (message: string) => void
  #chain: Promise<unknown> = Promise.resolve()

  constructor(
    store: BoardStore,
    changed: (revision: number) => void,
    log: (message: string) => void
  ) {
    this.#store = store
    this.#changed = changed
    this.#log = log
  }

  serial<T>(task: () => Promise<T>): Promise<T> {
    const result = this.#chain.then(task)
    this.#chain = result.catch(() => undefined)
    return result
  }

  // Resolves when everything queued so far has run.
  settled(): Promise<unknown> {
    return this.#chain
  }

  // Stores `next` (finished runs pruned) and makes it the board; tells the panel once it is
  // durable. `kind` says how much room the save may use (see `SaveKind`). Only chain tasks call it.
  async commit(next: BoardData, kind: SaveKind = 'edit'): Promise<{ ok: true } | Failure> {
    const saved = await this.#store.save(pruneRuns(next), kind)
    if (!saved.ok) {
      // A refusal for lack of room is the person's to read; a failing storage, or a run that
      // could not be recorded, is for the log.
      if (saved.detail !== undefined || kind === 'run') {
        this.#log(saved.detail ?? saved.error)
      }
      return saved
    }
    this.data = saved.data
    try {
      this.#changed(saved.data.revision)
    } catch (error) {
      this.#log(`Could not tell the panel about the change: ${errorText(error)}`)
    }
    return { ok: true }
  }
}
