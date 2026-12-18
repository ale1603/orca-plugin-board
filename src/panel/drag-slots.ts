import type { BoardData } from '../shared/types'

// One column's card ids, top to bottom, as the board shows them.
export type DropColumn = { id: string; cardIds: readonly string[] }
// Where the carried card is, or would land: its column and its index there.
export type Slot = { columnId: string; index: number }
export type Box = { top: number; bottom: number; left: number; right: number }
export type Point = { x: number; y: number }
// Where the columns and the cards are on screen right now.
export type Rects = { column(id: string): Box | undefined; card(id: string): Box | undefined }

// Half the gap between two columns: the gutter belongs to the nearer column, so crossing it does
// not close the gap in one column and open it in the next.
export const HALF_GUTTER = 4

export const columnsOf = (board: BoardData): DropColumn[] =>
  board.columns.map((column) => ({
    id: column.id,
    cardIds: board.cards.filter((card) => card.columnId === column.id).map((card) => card.id)
  }))

export function slotOf(columns: readonly DropColumn[], cardId: string): Slot | undefined {
  const column = columns.find((entry) => entry.cardIds.includes(cardId))
  return column ? { columnId: column.id, index: column.cardIds.indexOf(cardId) } : undefined
}

// `cardId` moved to `slot` (the index is clamped to the column). The same array when the card is
// already there or either is unknown, so an unchanged aim does not render again.
export function placeAt(
  columns: readonly DropColumn[],
  cardId: string,
  slot: Slot
): readonly DropColumn[] {
  const into = columns.find((column) => column.id === slot.columnId)
  if (!into || !slotOf(columns, cardId)) {
    return columns
  }
  const rest = into.cardIds.filter((id) => id !== cardId)
  const at = Math.min(Math.max(slot.index, 0), rest.length)
  const next = rest.toSpliced(at, 0, cardId)
  if (next.length === into.cardIds.length && next.every((id, i) => id === into.cardIds[i])) {
    return columns
  }
  return columns.map((column) =>
    column.id === into.id
      ? { ...column, cardIds: next }
      : { ...column, cardIds: column.cardIds.filter((id) => id !== cardId) }
  )
}

// The slot under the pointer: the column it is over (gutters count as the nearer column) and, in
// it, how many other cards have their middle above the pointer. Over the open slot itself the card
// stays. The cards below the open slot are measured as if it were closed, so opening it never
// moves the answer and the gap does not flicker. Undefined outside every column (a release there
// cancels). Only the pointer counts, never where the card was grabbed.
export function pointerTarget(
  columns: readonly DropColumn[],
  cardId: string,
  point: Point,
  rects: Rects
): Slot | undefined {
  const column = columns.find((entry) => {
    const box = rects.column(entry.id)
    return (
      box !== undefined &&
      point.x >= box.left - HALF_GUTTER &&
      point.x <= box.right + HALF_GUTTER &&
      point.y >= box.top &&
      point.y <= box.bottom
    )
  })
  if (!column) {
    return undefined
  }
  const at = column.cardIds.indexOf(cardId)
  const own = at === -1 ? undefined : rects.card(cardId)
  if (own && point.y >= own.top && point.y <= own.bottom) {
    return { columnId: column.id, index: at }
  }
  // The cards after the slot sit lower by its height and one gap.
  const next = own ? rects.card(column.cardIds[at + 1] ?? '') : undefined
  const lift = own && next ? next.top - own.top : 0
  let index = 0
  column.cardIds.forEach((id, position) => {
    const box = id === cardId ? undefined : rects.card(id)
    const middle = box ? (box.top + box.bottom) / 2 - (position > at ? lift : 0) : Infinity
    if (point.y > middle) {
      index += 1
    }
  })
  return { columnId: column.id, index }
}
