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
  return `Column ${name}, position ${slot.index + 1} of ${count}${others + 1 > count ? ' shown' : ''}.`
}

export const titleOf = (board: BoardData, cardId: string): string =>
  board.cards.find((card) => card.id === cardId)?.title ?? 'The card'

export const DRAG_TEXT = {
  pickedUp: (title: string, where: string) => `Picked up ${title}. ${where}`,
  dropped: (title: string, where: string) => `Dropped ${title}. ${where}`,
  cancelled: (title: string, where: string) => `Move cancelled. ${title} is back. ${where}`,
  gone: (title: string) => `Move cancelled: ${title} changed on the board meanwhile.`,
  readOnly: 'The board is read-only, so cards cannot be moved.',
  busy: 'The last change is still being saved. Try again in a moment.',
  instructions:
    'To move the card, press Space, then the arrow keys. Press Space to drop it or Escape to cancel. ' +
    'F2 renames it, Delete deletes it, Shift+F10 opens its menu, Enter opens its details.'
}
