import { t } from '../shared/i18n'
import type { BoardData } from '../shared/types'
import { slotOf, type DropColumn } from './drag-slots'

// What the polite live region says while a card is carried.

// Positions count the cards on screen, the ones the arrow keys go through; while a search hides
// some of a column's cards, the count says "shown".
export function positionText(
  board: BoardData,
  columns: readonly DropColumn[],
  cardId: string
): string {
  const slot = slotOf(columns, cardId)
  const count = columns.find((column) => column.id === slot?.columnId)?.cardIds.length
  const name = board.columns.find((column) => column.id === slot?.columnId)?.name
  if (!slot || count === undefined || name === undefined) {
    return ''
  }
  const others = board.cards.filter(
    (card) => card.columnId === slot.columnId && card.id !== cardId
  ).length
  const where = { column: name, position: slot.index + 1, count }
  return t(others + 1 > count ? 'drag.positionShown' : 'drag.position', where)
}

export const titleOf = (board: BoardData, cardId: string): string =>
  board.cards.find((card) => card.id === cardId)?.title ?? t('drag.theCard')

export const DRAG_TEXT = {
  pickedUp: (title: string, where: string) => t('drag.pickedUp', { title, where }),
  dropped: (title: string, where: string) => t('drag.dropped', { title, where }),
  cancelled: (title: string, where: string) => t('drag.cancelled', { title, where }),
  gone: (title: string) => t('drag.gone', { title }),
  readOnly: () => t('drag.readOnly'),
  busy: () => t('drag.busy'),
  instructions: () => t('drag.instructions')
}
