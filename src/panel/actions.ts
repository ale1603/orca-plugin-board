import { useState } from 'react'
import type { BoardCommand } from '../shared/commands'
import { t } from '../shared/i18n'
import type { BoardData } from '../shared/types'
import type { Message } from './ui/toast-state'

// What the controls that change the board get: the board as the worker last sent it (not the one
// a drag holds still), whether it may change, a way to send a change with its preview, a way to
// say something to the person, and the newest thing said (a refusal, for one).
export type BoardActions = {
  board: BoardData
  readOnly: boolean
  act(command: BoardCommand): Promise<boolean>
  tell(text: string): void
  message: Message | undefined
}

// The newest message since the caller mounted, or since it last called `clear` (before trying
// again). A modal dialog shows it itself: the toast is under the dialog then, covered and not
// read out.
export function useNewMessage(actions: BoardActions): { text: string | undefined; clear(): void } {
  const latest = actions.message
  const [since, setSince] = useState(() => latest?.id ?? 0)
  return {
    text: latest && latest.id > since ? latest.text : undefined,
    clear: () => setSince(latest?.id ?? 0)
  }
}

export const readOnlyText = (): string => t('board.readOnly')

export const cardSelector = (cardId: string): string => `[data-card-id="${CSS.escape(cardId)}"]`
export const columnSelector = (columnId: string): string =>
  `[data-column-id="${CSS.escape(columnId)}"]`

// Once React has drawn the change, the focus goes to what `find` returns, unless the person has
// moved it somewhere else meanwhile. A change made after a reply may be drawn a frame or two
// later, so it looks again for a few frames.
export function focusSoon(find: () => Element | null | undefined, frames = 5): void {
  const before = document.activeElement
  requestAnimationFrame(function look() {
    const now = document.activeElement
    if (now !== before && now !== document.body) {
      return
    }
    const element = find()
    if (element instanceof HTMLElement) {
      element.focus({ preventScroll: true })
      element.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    } else if (--frames > 0) {
      requestAnimationFrame(look)
    }
  })
}

// What takes the focus once `id` has gone from `ids`: the next one, else the one before.
export function afterRemoval(ids: readonly string[], id: string): string | undefined {
  const at = ids.indexOf(id)
  return at === -1 ? undefined : (ids[at + 1] ?? ids[at - 1])
}
