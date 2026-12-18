// The keys the panel answers to outside a drag. Keys reach the panel only while its frame has the
// focus, so none of these can take a key from a terminal or from Orca itself.

export type KeyPress = Pick<
  KeyboardEvent,
  'key' | 'altKey' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'repeat' | 'defaultPrevented'
>

// Where the key was pressed: in a text field, with a dialog or menu open, or during a drag.
export type KeyContext = { typing: boolean; overlay: boolean; dragging: boolean }

const bare = (event: KeyPress): boolean =>
  !(event.altKey || event.ctrlKey || event.metaKey || event.shiftKey)

// `N` for a new card, as in other boards. A bare letter, so it never takes a chord that Orca or
// the system uses (Ctrl/Cmd+N), and only while nothing else would use the key.
export const opensQuickAdd = (event: KeyPress, context: KeyContext): boolean =>
  event.key.toLowerCase() === 'n' &&
  bare(event) &&
  !event.repeat &&
  !event.defaultPrevented &&
  !context.typing &&
  !context.overlay &&
  !context.dragging

// Ctrl+F (Cmd+F on a Mac): the frame's own find is of no use on a board, so it searches the cards.
export const focusesSearch = (event: KeyPress): boolean =>
  event.key.toLowerCase() === 'f' &&
  (event.ctrlKey || event.metaKey) &&
  !event.altKey &&
  !event.shiftKey &&
  !event.defaultPrevented

export type CardKey = 'rename' | 'delete' | 'menu'

// What a key does on a focused card besides moving it: F2 renames, Delete (Backspace on a Mac
// keyboard, which has no Delete key) asks to delete, the context menu key or Shift+F10 opens the
// card's menu.
export function cardKey(event: KeyPress): CardKey | undefined {
  if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) {
    return undefined
  }
  if (event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey)) {
    return 'menu'
  }
  if (event.shiftKey || event.repeat) {
    return undefined
  }
  if (event.key === 'F2') {
    return 'rename'
  }
  return event.key === 'Delete' || event.key === 'Backspace' ? 'delete' : undefined
}
