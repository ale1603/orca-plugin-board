import { placeAt, slotOf, type DropColumn } from './drag-slots'

export type KeyIntent = 'pick-up' | 'open' | 'focus' | 'move' | 'drop' | 'cancel'

const ARROWS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'])

// What a key does on a card. At rest: Space picks it up, Enter opens it, the arrows, Home and End
// move the focus. While it is carried: the arrows move it, Space (or Enter) drops it, Escape puts
// it back.
export function keyIntent(key: string, carrying: boolean): KeyIntent | undefined {
  if (carrying) {
    if (ARROWS.has(key)) {
      return 'move'
    }
    if (key === ' ' || key === 'Enter') {
      return 'drop'
    }
    return key === 'Escape' ? 'cancel' : undefined
  }
  if (key === ' ') {
    return 'pick-up'
  }
  if (key === 'Enter') {
    return 'open'
  }
  return ARROWS.has(key) || key === 'Home' || key === 'End' ? 'focus' : undefined
}

// Roving focus: the card a key sends the focus to, or undefined when it stays. Up, Down, Home and
// End stay in the column; Left and Right go to the nearest column with cards, at the same index or
// its last card.
export function focusMove(
  columns: readonly DropColumn[],
  cardId: string,
  key: string
): string | undefined {
  const slot = slotOf(columns, cardId)
  const at = columns.findIndex((column) => column.id === slot?.columnId)
  const ids = columns[at]?.cardIds
  if (!slot || !ids) {
    return undefined
  }
  switch (key) {
    case 'ArrowUp':
      return ids[slot.index - 1]
    case 'ArrowDown':
      return ids[slot.index + 1]
    case 'Home':
      return ids[0]
    case 'End':
      return ids.at(-1)
  }
  const step = key === 'ArrowLeft' ? -1 : key === 'ArrowRight' ? 1 : 0
  for (let index = at + step; step !== 0 && index >= 0 && index < columns.length; index += step) {
    const next = columns[index]?.cardIds ?? []
    if (next.length > 0) {
      return next[Math.min(slot.index, next.length - 1)]
    }
  }
  return undefined
}

// A keyboard drag: Up and Down move the card one place in its column; Left and Right carry it to
// the neighbouring column (an empty one too) at the same index, or at its end when that column is
// shorter. At an edge, or for any other key, nothing changes (the same array: `placeAt` clamps).
export function keyboardMove(
  columns: readonly DropColumn[],
  cardId: string,
  key: string
): readonly DropColumn[] {
  const slot = slotOf(columns, cardId)
  const at = columns.findIndex((column) => column.id === slot?.columnId)
  if (!slot) {
    return columns
  }
  if (key === 'ArrowUp' || key === 'ArrowDown') {
    const index = slot.index + (key === 'ArrowUp' ? -1 : 1)
    return placeAt(columns, cardId, { columnId: slot.columnId, index })
  }
  const step = key === 'ArrowLeft' ? -1 : key === 'ArrowRight' ? 1 : 0
  const next = step === 0 ? undefined : columns[at + step]
  return next ? placeAt(columns, cardId, { columnId: next.id, index: slot.index }) : columns
}
