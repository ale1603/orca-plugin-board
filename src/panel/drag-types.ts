import type { BoardCommand } from '../shared/commands'
import type { BoardData } from '../shared/types'
import type { DropColumn } from './drag-slots'

// Why a card cannot be picked up right now: a read-only board, or a change still being saved (a
// drag starts only once it has settled, so moves are never sent out of order).
export type Lock = 'read-only' | 'busy' | undefined

// A card being carried. `board` is the board when it was picked up: it stays on screen until the
// drag ends, so a push cannot move cards under the pointer. The newest board shows after the drop.
export type Drag = {
  cardId: string
  keyboard: boolean
  board: BoardData
  // The columns as they were, where a cancel puts the card back.
  home: readonly DropColumn[]
  // The columns as shown, with the card at the slot it would land in.
  columns: readonly DropColumn[]
  // The pointer overlay's width: the card's own.
  width: number
  // Dropped: the overlay glides into the slot before the drag ends.
  settling: boolean
}

export type DragOptions = {
  board: BoardData
  // The board's cards as shown, column by column: only those a search lets through. A drag and
  // the arrow keys work on these; the move sent is anchored to them (see drop-target).
  shown: readonly DropColumn[]
  lock: Lock
  send(command: BoardCommand, preview?: BoardData): Promise<boolean>
  onOpen(cardId: string): void
}

export type DragHost = {
  show(drag: Drag | undefined): void
  say(text: string): void
}
