import { describe, expect, it } from 'vitest'
import { focusMove, keyboardMove, keyIntent } from './drag-keys'

const COLUMNS = [
  { id: 'todo', cardIds: ['t1', 't2', 't3'] },
  { id: 'empty', cardIds: [] },
  { id: 'doing', cardIds: ['d1'] },
  { id: 'done', cardIds: ['x1', 'x2'] }
]
const order = (columns: readonly { id: string; cardIds: readonly string[] }[]) =>
  Object.fromEntries(columns.map((column) => [column.id, column.cardIds]))

describe('keyIntent', () => {
  it('at rest: Space picks up, Enter opens, arrows Home and End move the focus', () => {
    expect(keyIntent(' ', false)).toBe('pick-up')
    expect(keyIntent('Enter', false)).toBe('open')
    for (const key of ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End']) {
      expect(keyIntent(key, false)).toBe('focus')
    }
    expect(keyIntent('Escape', false)).toBeUndefined()
    expect(keyIntent('a', false)).toBeUndefined()
  })

  it('carrying: arrows move, Space or Enter drops, Escape cancels, Home and End do nothing', () => {
    for (const key of ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']) {
      expect(keyIntent(key, true)).toBe('move')
    }
    expect(keyIntent(' ', true)).toBe('drop')
    expect(keyIntent('Enter', true)).toBe('drop')
    expect(keyIntent('Escape', true)).toBe('cancel')
    expect(keyIntent('Home', true)).toBeUndefined()
    expect(keyIntent('Tab', true)).toBeUndefined()
  })
})

describe('focusMove', () => {
  it('moves up and down inside the column and stops at its ends', () => {
    expect(focusMove(COLUMNS, 't2', 'ArrowUp')).toBe('t1')
    expect(focusMove(COLUMNS, 't2', 'ArrowDown')).toBe('t3')
    expect(focusMove(COLUMNS, 't1', 'ArrowUp')).toBeUndefined()
    expect(focusMove(COLUMNS, 't3', 'ArrowDown')).toBeUndefined()
  })

  it('goes to the first and the last card of the column with Home and End', () => {
    expect(focusMove(COLUMNS, 't2', 'Home')).toBe('t1')
    expect(focusMove(COLUMNS, 't2', 'End')).toBe('t3')
  })

  it('skips empty columns and lands on the nearest index across columns', () => {
    expect(focusMove(COLUMNS, 't3', 'ArrowRight')).toBe('d1')
    expect(focusMove(COLUMNS, 'd1', 'ArrowLeft')).toBe('t1')
    expect(focusMove(COLUMNS, 'd1', 'ArrowRight')).toBe('x1')
    expect(focusMove(COLUMNS, 'x2', 'ArrowLeft')).toBe('d1')
    expect(focusMove(COLUMNS, 'x2', 'ArrowRight')).toBeUndefined()
    expect(focusMove(COLUMNS, 't2', 'ArrowLeft')).toBeUndefined()
  })

  it('does nothing for other keys or an unknown card', () => {
    expect(focusMove(COLUMNS, 't1', 'a')).toBeUndefined()
    expect(focusMove(COLUMNS, 'gone', 'ArrowDown')).toBeUndefined()
  })
})

describe('keyboardMove', () => {
  it('moves the card one place inside its column, and not past either end', () => {
    expect(order(keyboardMove(COLUMNS, 't2', 'ArrowDown')).todo).toEqual(['t1', 't3', 't2'])
    expect(order(keyboardMove(COLUMNS, 't2', 'ArrowUp')).todo).toEqual(['t2', 't1', 't3'])
    expect(keyboardMove(COLUMNS, 't3', 'ArrowDown')).toBe(COLUMNS)
    expect(keyboardMove(COLUMNS, 't1', 'ArrowUp')).toBe(COLUMNS)
  })

  it('carries the card into an empty neighbour and on, keeping its index where it can', () => {
    const once = keyboardMove(COLUMNS, 't2', 'ArrowRight')
    expect(order(once)).toEqual({
      todo: ['t1', 't3'],
      empty: ['t2'],
      doing: ['d1'],
      done: ['x1', 'x2']
    })
    expect(order(keyboardMove(COLUMNS, 't3', 'ArrowRight')).empty).toEqual(['t3'])
    expect(order(keyboardMove(COLUMNS, 'x2', 'ArrowLeft')).doing).toEqual(['d1', 'x2'])
    // From the empty column (index 0) it lands at the top of the next one.
    const twice = keyboardMove(once, 't2', 'ArrowRight')
    expect(order(twice).doing).toEqual(['t2', 'd1'])
    const back = keyboardMove(keyboardMove(twice, 't2', 'ArrowLeft'), 't2', 'ArrowLeft')
    expect(order(back).todo).toEqual(['t2', 't1', 't3'])
  })

  it('stops at the first and the last column', () => {
    expect(keyboardMove(COLUMNS, 't1', 'ArrowLeft')).toBe(COLUMNS)
    expect(keyboardMove(COLUMNS, 'x1', 'ArrowRight')).toBe(COLUMNS)
  })

  it('ignores other keys and unknown cards, and keeps every card once', () => {
    expect(keyboardMove(COLUMNS, 't1', 'Home')).toBe(COLUMNS)
    expect(keyboardMove(COLUMNS, 'gone', 'ArrowRight')).toBe(COLUMNS)
    let columns: readonly { id: string; cardIds: readonly string[] }[] = COLUMNS
    for (const key of [
      'ArrowRight',
      'ArrowDown',
      'ArrowRight',
      'ArrowUp',
      'ArrowRight',
      'ArrowLeft'
    ]) {
      columns = keyboardMove(columns, 't1', key)
      expect(columns.flatMap((column) => column.cardIds).toSorted()).toEqual([
        'd1',
        't1',
        't2',
        't3',
        'x1',
        'x2'
      ])
    }
  })
})
