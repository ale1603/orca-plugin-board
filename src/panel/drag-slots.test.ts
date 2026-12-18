import { describe, expect, it } from 'vitest'
import { columnsOf, placeAt, pointerTarget, slotOf, type Box } from './drag-slots'

const COLUMNS = [
  { id: 'todo', cardIds: ['t1', 't2', 't3'] },
  { id: 'doing', cardIds: ['d1', 'd2'] },
  { id: 'done', cardIds: [] }
]
const order = (columns: readonly { id: string; cardIds: readonly string[] }[]) =>
  Object.fromEntries(columns.map((column) => [column.id, column.cardIds]))

// Columns 100px wide with an 8px gutter. Cards 40px tall with 6px between them from y=40, so their
// middles are at 60, 106 and 152.
const box = (left: number, top: number, height: number): Box => ({
  left,
  right: left + 100,
  top,
  bottom: top + height
})
const COLUMN_BOXES: Record<string, Box> = {
  todo: box(0, 0, 200),
  doing: box(108, 0, 200),
  done: box(216, 0, 200)
}
const CARD_BOXES: Record<string, Box> = {
  t1: box(0, 40, 40),
  t2: box(0, 86, 40),
  t3: box(0, 132, 40),
  d1: box(108, 40, 40),
  d2: box(108, 86, 40)
}
const RECTS = { column: (id: string) => COLUMN_BOXES[id], card: (id: string) => CARD_BOXES[id] }
const aim = (cardId: string, x: number, y: number) =>
  pointerTarget(COLUMNS, cardId, { x, y }, RECTS)

describe('columnsOf', () => {
  it('lists each column with its cards in the stored order, empty columns included', () => {
    const card = (id: string, columnId: string) => ({
      id,
      columnId,
      title: id,
      moveSeq: 1,
      createdAt: 0,
      updatedAt: 0
    })
    const columns = columnsOf({
      version: 1,
      revision: 0,
      columns: ['a', 'b', 'c'].map((id) => ({ id, name: id, rules: [] })),
      cards: [card('x', 'b'), card('y', 'a'), card('z', 'b')],
      runs: []
    })
    expect(columns).toEqual([
      { id: 'a', cardIds: ['y'] },
      { id: 'b', cardIds: ['x', 'z'] },
      { id: 'c', cardIds: [] }
    ])
  })
})

describe('pointerTarget', () => {
  it('counts the cards of another column whose middle is above the pointer', () => {
    expect(aim('t1', 150, 10)).toEqual({ columnId: 'doing', index: 0 })
    expect(aim('t1', 150, 59)).toEqual({ columnId: 'doing', index: 0 })
    expect(aim('t1', 150, 61)).toEqual({ columnId: 'doing', index: 1 })
    expect(aim('t1', 150, 107)).toEqual({ columnId: 'doing', index: 2 })
    expect(aim('t1', 150, 199)).toEqual({ columnId: 'doing', index: 2 })
  })

  it('measures its own column as if the open slot were closed', () => {
    // Without t1 (40..80) t2 and t3 would sit 46px higher, with middles at 60 and 106.
    expect(aim('t1', 50, 85)).toEqual({ columnId: 'todo', index: 1 })
    expect(aim('t1', 50, 107)).toEqual({ columnId: 'todo', index: 2 })
    // Cards above the carried one do not move.
    expect(aim('t3', 50, 100)).toEqual({ columnId: 'todo', index: 1 })
    expect(aim('t3', 50, 107)).toEqual({ columnId: 'todo', index: 2 })
  })

  it('keeps the card in its open slot while the pointer is over it', () => {
    expect(aim('t2', 50, 120)).toEqual({ columnId: 'todo', index: 1 })
    expect(aim('t1', 50, 70)).toEqual({ columnId: 'todo', index: 0 })
    expect(aim('t2', 50, 131)).toEqual({ columnId: 'todo', index: 2 })
    expect(aim('t2', 50, 50)).toEqual({ columnId: 'todo', index: 0 })
  })

  it('gives the gutter to the nearer column', () => {
    expect(aim('t1', 103, 50)?.columnId).toBe('todo')
    expect(aim('t1', 105, 50)?.columnId).toBe('doing')
    expect(aim('d1', 212, 50)?.columnId).toBe('doing')
    expect(aim('d1', 213, 50)?.columnId).toBe('done')
  })

  it('aims at the top of a column with no cards', () => {
    expect(aim('t1', 250, 150)).toEqual({ columnId: 'done', index: 0 })
  })

  it('is undefined outside every column, where a release cancels', () => {
    expect(aim('t1', 50, -1)).toBeUndefined()
    expect(aim('t1', 50, 201)).toBeUndefined()
    expect(aim('t1', 400, 50)).toBeUndefined()
  })

  it('never answers an index past the other cards of the column', () => {
    const others: Record<string, number> = { t1: 2, t2: 2, t3: 2, d1: 3 }
    for (let y = 0; y <= 200; y += 3) {
      for (const [cardId, count] of Object.entries(others)) {
        const slot = aim(cardId, 50, y)
        expect(slot?.index).toBeLessThanOrEqual(count)
        expect(slot?.index).toBeGreaterThanOrEqual(0)
      }
    }
  })
})

describe('placeAt', () => {
  it('moves the card to the slot, clamping the index to the column', () => {
    expect(order(placeAt(COLUMNS, 't1', { columnId: 'doing', index: 1 }))).toEqual({
      todo: ['t2', 't3'],
      doing: ['d1', 't1', 'd2'],
      done: []
    })
    expect(order(placeAt(COLUMNS, 't1', { columnId: 'doing', index: 9 })).doing).toEqual([
      'd1',
      'd2',
      't1'
    ])
    expect(order(placeAt(COLUMNS, 't1', { columnId: 'todo', index: -3 })).todo).toEqual([
      't1',
      't2',
      't3'
    ])
    expect(order(placeAt(COLUMNS, 't1', { columnId: 'done', index: 0 })).done).toEqual(['t1'])
  })

  it('keeps every card exactly once', () => {
    for (const columnId of ['todo', 'doing', 'done']) {
      for (let index = 0; index < 4; index += 1) {
        const all = placeAt(COLUMNS, 'd2', { columnId, index }).flatMap((column) => column.cardIds)
        expect(all.toSorted()).toEqual(['d1', 'd2', 't1', 't2', 't3'])
        expect(slotOf(placeAt(COLUMNS, 'd2', { columnId, index }), 'd2')?.columnId).toBe(columnId)
      }
    }
  })

  it('returns the same array when nothing moves, so an unchanged aim does not render again', () => {
    expect(placeAt(COLUMNS, 't2', { columnId: 'todo', index: 1 })).toBe(COLUMNS)
    expect(placeAt(COLUMNS, 'gone', { columnId: 'doing', index: 0 })).toBe(COLUMNS)
    expect(placeAt(COLUMNS, 't1', { columnId: 'gone', index: 0 })).toBe(COLUMNS)
  })
})
