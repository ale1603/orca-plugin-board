import { describe, expect, it } from 'vitest'
import {
  reduceToast,
  shownMessage,
  TOAST_START,
  type ToastAction,
  type ToastState
} from './toast-state'

const run = (actions: ToastAction[], from: ToastState = TOAST_START): ToastState =>
  actions.reduce(reduceToast, from)
const first = { id: 1, text: 'The board is full.' }
const second = { id: 2, text: 'The board is full.' }

describe('toast', () => {
  it('shows a message until it expires', () => {
    expect(shownMessage(first, TOAST_START)).toBe(first)
    expect(shownMessage(first, run([{ type: 'expired', id: 1 }]))).toBeUndefined()
  })

  it('shows the same text again under a new id', () => {
    const state = run([{ type: 'expired', id: 1 }])
    expect(shownMessage(second, state)).toBe(second)
  })

  it('an older message expiring or dismissed late never hides a newer one', () => {
    expect(shownMessage(second, run([{ type: 'expired', id: 1 }]))).toBe(second)
    expect(shownMessage(second, run([{ type: 'dismissed', id: 1 }]))).toBe(second)
    expect(
      run([
        { type: 'expired', id: 2 },
        { type: 'expired', id: 1 }
      ]).closed
    ).toBe(2)
  })

  it('stays while hovered or focused, and expires once both are gone', () => {
    for (const hold of ['hovered', 'focused'] as const) {
      const held = run([
        { type: hold, on: true },
        { type: 'expired', id: 1 }
      ])
      expect(shownMessage(first, held)).toBe(first)
      const released = run(
        [
          { type: hold, on: false },
          { type: 'expired', id: 1 }
        ],
        held
      )
      expect(shownMessage(first, released)).toBeUndefined()
    }
  })

  it('is closed by hand even while hovered and focused, and holds nothing afterwards', () => {
    const state = run([
      { type: 'hovered', on: true },
      { type: 'focused', on: true },
      { type: 'dismissed', id: 1 }
    ])
    expect(shownMessage(first, state)).toBeUndefined()
    expect(shownMessage(second, run([{ type: 'expired', id: 2 }], state))).toBeUndefined()
  })

  it('shows nothing without a message', () => {
    expect(shownMessage(undefined, TOAST_START)).toBeUndefined()
  })
})
