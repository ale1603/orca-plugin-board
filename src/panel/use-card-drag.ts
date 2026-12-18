import {
  useEffect,
  useLayoutEffect,
  useState,
  type FocusEvent,
  type KeyboardEvent,
  type PointerEvent
} from 'react'
import { createDragController } from './drag-controller'
import type { Drag, DragOptions } from './drag-types'

// The board as it is drawn: frozen while a card is carried, with the card at its slot.
export function useCardDrag(options: DragOptions) {
  const [drag, show] = useState<Drag>()
  const [announcement, say] = useState('')
  // Roving focus: each column is one Tab stop, the card last focused in it (else its first).
  const [stops, setStops] = useState<Readonly<Record<string, string>>>({})
  const [controller] = useState(() => createDragController({ show, say }, options))
  useLayoutEffect(() => {
    controller.update(options)
    controller.rendered()
  })
  useEffect(() => controller.boardChanged(options.board), [controller, options.board])
  useEffect(() => () => controller.dispose(), [controller])

  const board = drag?.board ?? options.board
  const columns = drag?.columns ?? options.shown

  const tabStop = (columnId: string, cardIds: readonly string[]): string | undefined => {
    const remembered = stops[columnId]
    if (drag?.keyboard && cardIds.includes(drag.cardId)) {
      return drag.cardId
    }
    return remembered !== undefined && cardIds.includes(remembered) ? remembered : cardIds[0]
  }

  return {
    board,
    columns,
    drag,
    announcement,
    tabStop,
    mainRef: controller.main,
    overlayRef: controller.overlay,
    onPointerDown: (event: PointerEvent<HTMLElement>) => controller.pointerDown(event.nativeEvent),
    onKeyDown: (event: KeyboardEvent<HTMLElement>) => controller.keyDown(event.nativeEvent),
    onFocus(event: FocusEvent<HTMLElement>) {
      const card = event.target instanceof HTMLElement ? event.target : null
      const cardId = card?.dataset.cardId
      const columnId = card?.closest<HTMLElement>('[data-column-id]')?.dataset.columnId
      if (cardId && columnId) {
        setStops((before) =>
          before[columnId] === cardId ? before : { ...before, [columnId]: cardId }
        )
      }
    }
  }
}
