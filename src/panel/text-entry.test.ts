import { describe, expect, it } from 'vitest'
import { applyCommand } from '../shared/commands'
import { LIMITS } from '../shared/limits'
import { board, testContext } from '../shared/test-data'
import {
  cleanText,
  editOutcome,
  measure,
  QUICK_ADD_CLOSED,
  quickAddStep,
  type QuickAdd,
  type QuickAddEvent
} from './text-entry'

const MAX = 10
const open = (draft = ''): QuickAdd => ({ open: true, draft })
const step = (state: QuickAdd, event: QuickAddEvent) => quickAddStep(state, event, MAX)

describe('cleanText and measure', () => {
  it('collapse whitespace as the worker does, so lengths agree with its limit', () => {
    const typed = `  ${'a'.repeat(LIMITS.title - 1)}\n\n b  `
    expect(cleanText(typed).length).toBe(LIMITS.title + 1)
    const result = applyCommand(
      board(),
      { type: 'card.add', columnId: 'col-todo', title: typed },
      testContext()
    )
    expect(result.ok).toBe(false)
    expect(measure(typed, LIMITS.title)).toMatchObject({ length: LIMITS.title + 1, over: true })
    const fits = cleanText(typed).slice(0, LIMITS.title)
    expect(
      applyCommand(board(), { type: 'card.add', columnId: 'col-todo', title: fits }, testContext())
        .ok
    ).toBe(true)
    expect(measure(fits, LIMITS.title).over).toBe(false)
  })

  it('show the counter only near the limit', () => {
    expect(measure('a'.repeat(259), 300).near).toBe(false)
    expect(measure('a'.repeat(260), 300).near).toBe(true)
    expect(measure('a'.repeat(300), 300)).toMatchObject({ near: true, over: false })
  })
})

describe('quickAddStep', () => {
  it('opens, and keeps what is typed', () => {
    expect(step(QUICK_ADD_CLOSED, { type: 'open' }).state).toEqual(open())
    expect(step(open(), { type: 'typed', text: 'Ship' }).state).toEqual(open('Ship'))
  })

  it('Enter sends the cleaned title, clears the field and stays open for the next', () => {
    expect(step(open('  Ship   it '), { type: 'enter' })).toEqual({
      state: open(),
      create: 'Ship it'
    })
  })

  it('Enter on blank text sends nothing and stays open', () => {
    expect(step(open('   '), { type: 'enter' })).toEqual({ state: open('   ') })
  })

  it('Escape closes and forgets the text', () => {
    expect(step(open('Ship'), { type: 'escape' })).toEqual({ state: QUICK_ADD_CLOSED })
  })

  it('leaving with text sends it and closes; leaving empty just closes', () => {
    expect(step(open('Ship'), { type: 'blur' })).toEqual({
      state: QUICK_ADD_CLOSED,
      create: 'Ship'
    })
    expect(step(open(' '), { type: 'blur' })).toEqual({ state: QUICK_ADD_CLOSED })
  })

  it('a title over the limit is never sent and never cleared, by Enter or by leaving', () => {
    const long = open('a'.repeat(MAX + 1))
    expect(step(long, { type: 'enter' })).toEqual({ state: long, tooLong: true })
    expect(step(long, { type: 'blur' })).toEqual({ state: long, tooLong: true })
    expect(step(open('a'.repeat(MAX)), { type: 'enter' }).create).toBe('a'.repeat(MAX))
  })

  it('a refused title comes back into an empty field, open, even after leaving', () => {
    expect(step(open(), { type: 'refused', title: 'Ship' }).state).toEqual(open('Ship'))
    expect(step(QUICK_ADD_CLOSED, { type: 'refused', title: 'Ship' }).state).toEqual(open('Ship'))
  })

  it('a refused title never replaces text typed since', () => {
    expect(step(open('Next'), { type: 'refused', title: 'Ship' }).state).toEqual(open('Next'))
  })

  it('three Enters in a row send three titles in order, each exactly once', () => {
    let state = open()
    const sent: string[] = []
    for (const title of ['One', 'Two', 'Three']) {
      state = step(state, { type: 'typed', text: title }).state
      const result = step(state, { type: 'enter' })
      state = result.state
      sent.push(...(result.create ? [result.create] : []))
    }
    const leave = step(state, { type: 'blur' })
    expect(sent).toEqual(['One', 'Two', 'Three'])
    expect(leave.create).toBeUndefined()
  })
})

describe('editOutcome', () => {
  const limit = { tooLong: 'limit.columnName', max: MAX } as const

  it('Escape always closes, putting the old text back', () => {
    expect(editOutcome('Changed', 'Todo', 'escape', limit)).toEqual({ kind: 'close' })
  })

  it('an unchanged text (once cleaned) closes without sending', () => {
    expect(editOutcome('  Todo ', 'Todo', 'enter', limit)).toEqual({ kind: 'close' })
    expect(editOutcome('Todo', 'Todo', 'blur', limit)).toEqual({ kind: 'close' })
  })

  it('a changed text is sent cleaned, by Enter or by leaving', () => {
    expect(editOutcome(' Up  next ', 'Todo', 'enter', limit)).toEqual({
      kind: 'send',
      text: 'Up next'
    })
    expect(editOutcome('Up next', 'Todo', 'blur', limit)).toEqual({ kind: 'send', text: 'Up next' })
  })

  it('an emptied field waits on Enter and puts the old text back on leaving', () => {
    expect(editOutcome('  ', 'Todo', 'enter', limit)).toEqual({ kind: 'stay' })
    expect(editOutcome('', 'Todo', 'blur', limit)).toEqual({ kind: 'close' })
  })

  it('a text over the limit stays in the field with the reason', () => {
    const problem = 'The column name is too long (at most 10 characters).'
    expect(editOutcome('a'.repeat(11), 'Todo', 'enter', limit)).toEqual({ kind: 'stay', problem })
    expect(editOutcome('a'.repeat(11), 'Todo', 'blur', limit)).toEqual({ kind: 'stay', problem })
  })
})
