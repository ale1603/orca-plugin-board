import { useCallback, useEffect, useState } from 'react'
import type { DescriptionSaver } from './description-saver'
import { errorText, request } from './orca-bridge'

export type DescriptionLoad =
  | { phase: 'loading' }
  | { phase: 'failed'; message: string }
  | { phase: 'ready'; text: string }

const LOADING: DescriptionLoad = { phase: 'loading' }

// A card's description as the worker holds it, read once the sends of an earlier editor of the card
// have landed. Text the worker does not have (a refused save) comes back instead, so reopening a
// card never shows older text than was typed. Until the text is read nothing can be edited, so an
// empty field is never saved over a description.
export function useDescription(
  cardId: string,
  saver: DescriptionSaver
): { load: DescriptionLoad; retry(): void } {
  const [load, setLoad] = useState<DescriptionLoad>(LOADING)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let alive = true
    void saver
      .idle()
      .then(() => request('board.description.get', { cardId }))
      .then(
        ({ text }) => {
          // Only the card's current editor: a superseded one must not put text into the card.
          if (alive && saver.isCurrent()) {
            setLoad({ phase: 'ready', text: saver.unsaved() ?? text })
          }
        },
        (error: unknown) => {
          if (alive) {
            setLoad({ phase: 'failed', message: errorText(error) })
          }
        }
      )
    return () => {
      alive = false
    }
  }, [cardId, saver, attempt])

  const retry = useCallback(() => {
    setLoad(LOADING)
    setAttempt((count) => count + 1)
  }, [])
  return { load, retry }
}
