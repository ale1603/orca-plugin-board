import { Refusal } from '../shared/context'
import type { GitlabItem } from '../shared/gitlab'
import { t } from '../shared/i18n'
import { importCards } from '../shared/import-cards'
import type { BoardState } from './board-state'
import type { BoardStore } from './board-store'
import { stopping } from './notices'
import { failure, type Failure } from './storage-port'

export type ImportReply = { added: number; skipped: number; notice: string | null }

type Deps = {
  state: BoardState
  store: BoardStore
  now: () => number
  newId: () => string
  log: (message: string) => void
}

// Turns issues into cards in one step of the board's chain: the cards are stored, then each one's
// text. Nothing is queued (see `importCards`), so no agent can start before the text is there.
export class IssueImport {
  readonly #deps: Deps

  constructor(deps: Deps) {
    this.#deps = deps
  }

  run(
    columnId: string,
    items: readonly GitlabItem[]
  ): Promise<({ ok: true } & ImportReply) | Failure> {
    const { state, store, log } = this.#deps
    return state.serial(async () => {
      if (state.stopped) {
        return failure(stopping())
      }
      if (state.readOnly !== undefined) {
        return failure(state.readOnly)
      }
      let applied: ReturnType<typeof importCards>
      try {
        applied = importCards(
          state.data,
          columnId,
          items.map((item) => ({ title: item.title, link: { url: item.url, ref: item.ref } })),
          { now: this.#deps.now(), newId: this.#deps.newId }
        )
      } catch (error) {
        if (error instanceof Refusal) {
          return failure(error.message)
        }
        throw error
      }
      const saved = await state.commit(applied.data, 'add')
      if (!saved.ok) {
        return saved
      }
      const textOf = new Map(items.map((item) => [item.url, item.description]))
      const unsaved: string[] = []
      for (const { cardId, url } of applied.added) {
        const text = textOf.get(url) ?? ''
        if (text === '') {
          continue
        }
        const written = await store.setDescription(cardId, text, { session: 'import', seq: 1 })
        if (!written.ok) {
          log(written.detail ?? written.error)
          unsaved.push(written.error)
        }
      }
      return {
        ok: true,
        added: applied.added.length,
        skipped: applied.skipped,
        notice:
          unsaved.length === 0
            ? null
            : t('import.noText', { n: unsaved.length, reason: unsaved[0] ?? '' })
      }
    })
  }
}
