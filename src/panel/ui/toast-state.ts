// One message at a time, the newest. Each message has an id that only grows, so the same text
// said twice shows again, and closing an old one never hides a newer one.
export type Message = { id: number; text: string }

// `closed`: the newest id closed so far. A message stays while the pointer is over it or the
// focus is in it.
export type ToastState = { closed: number; hovered: boolean; focused: boolean }

export type ToastAction =
  | { type: 'hovered'; on: boolean }
  | { type: 'focused'; on: boolean }
  | { type: 'expired'; id: number }
  | { type: 'dismissed'; id: number }

export const TOAST_MS = 6000

export const TOAST_START: ToastState = { closed: 0, hovered: false, focused: false }

export const holding = (state: ToastState): boolean => state.hovered || state.focused

export function reduceToast(state: ToastState, action: ToastAction): ToastState {
  switch (action.type) {
    case 'hovered':
      return { ...state, hovered: action.on }
    case 'focused':
      return { ...state, focused: action.on }
    case 'expired':
      return holding(state) ? state : { ...state, closed: Math.max(state.closed, action.id) }
    case 'dismissed':
      // The toast goes with the pointer and the focus in it, so neither can hold the next one.
      return { closed: Math.max(state.closed, action.id), hovered: false, focused: false }
  }
}

export const shownMessage = (
  message: Message | undefined,
  state: ToastState
): Message | undefined => (message && message.id > state.closed ? message : undefined)
