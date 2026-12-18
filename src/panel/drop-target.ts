import { applyCommand, type BoardCommand } from '../shared/commands'
import type { BoardData } from '../shared/types'
import { columnsOf, slotOf, type DropColumn } from './drag-slots'

// What `card.move` needs: the column, and the index among its other cards.
export type DropTarget = { toColumnId: string; toIndex: number }

// Where `cardId` goes in a column as the worker holds it now (`stored`), given where the person
// saw it land (`shown`, which holds the card). The shown list can be filtered by a search, or older
// than the worker's (pushes are held during a drag), so the drop is anchored to its neighbours:
// before the first card shown after it that the worker still has there, else after the nearest
// one shown before it, else at the end.
export function storedIndex(
  stored: readonly string[],
  shown: readonly string[],
  cardId: string
): number {
  const others = stored.filter((id) => id !== cardId)
  const at = shown.indexOf(cardId)
  for (const id of shown.slice(at + 1)) {
    const index = others.indexOf(id)
    if (index !== -1) {
      return index
    }
  }
  for (const id of shown.slice(0, Math.max(at, 0)).reverse()) {
    const index = others.indexOf(id)
    if (index !== -1) {
      return index + 1
    }
  }
  return others.length
}

// The move to send for a card shown at its slot in `shown`, or undefined when it would land where
// the worker already has it (the worker refuses that move) or the card or column is gone.
export function dropTarget(
  stored: readonly DropColumn[],
  shown: readonly DropColumn[],
  cardId: string
): DropTarget | undefined {
  const end = slotOf(shown, cardId)
  const from = slotOf(stored, cardId)
  const into = stored.find((column) => column.id === end?.columnId)
  const seen = shown.find((column) => column.id === end?.columnId)
  if (!from || !into || !seen) {
    return undefined
  }
  const toIndex = storedIndex(into.cardIds, seen.cardIds, cardId)
  return from.columnId === into.id && from.index === toIndex
    ? undefined
    : { toColumnId: into.id, toIndex }
}

// True when a drag can no longer land: the card is gone or has left the column it was picked up
// from (someone moved it, or deleted that column), or the column it is over is gone.
export const vanished = (
  stored: readonly DropColumn[],
  cardId: string,
  fromColumnId: string | undefined,
  overColumnId: string | undefined
): boolean =>
  slotOf(stored, cardId)?.columnId !== fromColumnId ||
  !stored.some((column) => column.id === overColumnId)

let previews = 0
// The ids of cards and runs a preview makes; the worker's reply replaces them.
const previewCtx = () => ({ now: Date.now(), newId: () => `preview-${(previews += 1)}` })

// A card only the preview has: the worker does not know it yet, so it cannot be changed.
export const isPreviewId = (id: string): boolean => id.startsWith('preview-')

// The board `command` gives, computed as the worker will, or undefined when that refuses it (the
// worker's answer is then the one shown).
export function previewOf(board: BoardData, command: BoardCommand): BoardData | undefined {
  const preview = applyCommand(board, command, previewCtx())
  return preview.ok ? preview.data : undefined
}

// The `card.move` to send for a card shown at its slot in `shown`, and the board it gives, computed
// as the worker will (no preview when that refuses it: the worker's answer is then the one shown).
// Undefined when there is nothing to send.
export function moveFor(
  board: BoardData,
  shown: readonly DropColumn[],
  cardId: string
): { command: BoardCommand; preview: BoardData | undefined } | undefined {
  const target = dropTarget(columnsOf(board), shown, cardId)
  if (!target) {
    return undefined
  }
  const command: BoardCommand = { type: 'card.move', cardId, ...target }
  return { command, preview: previewOf(board, command) }
}
