import { t, type MessageKey } from '../shared/i18n'

// Typing a title or a name in place: what Enter, Escape and leaving the field do. Lengths are
// counted the way the worker counts them, on the text it would keep.

// What the worker keeps of single-line text: whitespace, newlines included, collapsed to one space.
export const cleanText = (text: string): string => text.replace(/\s+/g, ' ').trim()

// The counter shows from this many characters before the limit.
const COUNTER_MARGIN = 40

export type Measure = { length: number; max: number; near: boolean; over: boolean }

export function measure(text: string, max: number): Measure {
  const length = cleanText(text).length
  return { length, max, near: length >= max - COUNTER_MARGIN, over: length > max }
}

export const tooLongText = (key: MessageKey, max: number): string => t(key, { max })

// A column's quick add. It stays open after Enter for the next title. Leaving it creates what was
// typed, so typed text is never lost; a title the worker refuses comes back into an empty field.
export type QuickAdd = { open: boolean; draft: string }

export type QuickAddEvent =
  | { type: 'open' }
  | { type: 'typed'; text: string }
  | { type: 'enter' }
  | { type: 'escape' }
  | { type: 'blur' }
  | { type: 'refused'; title: string }

// `create`: the title to send. `tooLong`: nothing was sent because the title is over `max`.
export type QuickAddStep = { state: QuickAdd; create?: string; tooLong?: true }

export const QUICK_ADD_CLOSED: QuickAdd = { open: false, draft: '' }

export function quickAddStep(state: QuickAdd, event: QuickAddEvent, max: number): QuickAddStep {
  switch (event.type) {
    case 'open':
      return { state: { ...state, open: true } }
    case 'typed':
      return { state: { ...state, draft: event.text } }
    case 'escape':
      return { state: QUICK_ADD_CLOSED }
    case 'refused':
      // Text typed since is the person's; it is not replaced.
      return { state: state.draft === '' ? { open: true, draft: event.title } : state }
    case 'enter':
    case 'blur': {
      const title = cleanText(state.draft)
      const closed = event.type === 'blur'
      if (!title) {
        return { state: closed ? QUICK_ADD_CLOSED : state }
      }
      if (title.length > max) {
        return { state, tooLong: true }
      }
      // Cleared as soon as it is sent: a blur while the worker answers must not send it again.
      return { state: closed ? QUICK_ADD_CLOSED : { open: true, draft: '' }, create: title }
    }
  }
}

// A rename in place (or a new column's name). Escape puts the old text back. Enter and leaving the
// field send a changed text; text that cannot be sent keeps the field open, so it is not lost.
export type EditEnd = 'enter' | 'blur' | 'escape'

export type EditOutcome =
  | { kind: 'send'; text: string }
  | { kind: 'close' }
  | { kind: 'stay'; problem?: string }

export function editOutcome(
  draft: string,
  initial: string,
  end: EditEnd,
  limit: { tooLong: MessageKey; max: number }
): EditOutcome {
  const text = cleanText(draft)
  if (end === 'escape' || text === cleanText(initial)) {
    return { kind: 'close' }
  }
  if (!text) {
    // Emptied: leaving puts the old text back; Enter waits for a name.
    return end === 'blur' ? { kind: 'close' } : { kind: 'stay' }
  }
  if (text.length > limit.max) {
    return { kind: 'stay', problem: tooLongText(limit.tooLong, limit.max) }
  }
  return { kind: 'send', text }
}
