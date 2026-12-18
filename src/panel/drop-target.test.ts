import { describe, expect, it } from 'vitest'
import { applyCommand } from '../shared/commands'
import type { BoardData, Card } from '../shared/types'
import { columnsOf, placeAt } from './drag-slots'
import { dropTarget, isPreviewId, moveFor, previewOf, storedIndex, vanished } from './drop-target'

describe('storedIndex', () => {
  it('is the shown index when the lists agree', () => {
    const ids = ['a', 'b', 'c']
    expect(storedIndex(ids, ['x', 'a', 'b', 'c'], 'x')).toBe(0)
    expect(storedIndex(ids, ['a', 'b', 'x', 'c'], 'x')).toBe(2)
    expect(storedIndex(ids, ['a', 'b', 'c', 'x'], 'x')).toBe(3)
  })

  it('counts without the card when it moves inside its own column', () => {
    expect(storedIndex(['a', 'x', 'b', 'c'], ['a', 'b', 'x', 'c'], 'x')).toBe(2)
    expect(storedIndex(['x', 'a', 'b'], ['a', 'b', 'x'], 'x')).toBe(2)
  })

  it('stays before the same card when another one was put at the top meanwhile', () => {
    // Shown before the push: b1, x, b2. The worker now has "new" first.
    expect(storedIndex(['new', 'b1', 'b2'], ['b1', 'x', 'b2'], 'x')).toBe(2)
  })

  it('lands between the cards it was shown between when a search hides some', () => {
    // h1 and h2 are filtered out of the shown list.
    expect(storedIndex(['a', 'h1', 'h2', 'b'], ['a', 'x', 'b'], 'x')).toBe(3)
    expect(storedIndex(['a', 'h1'], ['a', 'x'], 'x')).toBe(1)
  })

  it('falls back to the card before it, then to the end, when its neighbours are gone', () => {
    expect(storedIndex(['a', 'c'], ['a', 'x', 'b'], 'x')).toBe(1)
    expect(storedIndex(['c', 'd'], ['a', 'x', 'b'], 'x')).toBe(2)
    expect(storedIndex([], ['x'], 'x')).toBe(0)
  })

  it('never answers past the end', () => {
    const stored = ['a', 'b', 'c', 'd']
    for (let at = 0; at <= 4; at += 1) {
      const shown = stored.filter((id) => id !== 'c').toSpliced(at, 0, 'x')
      const index = storedIndex(stored, shown, 'x')
      expect(index).toBeGreaterThanOrEqual(0)
      expect(index).toBeLessThanOrEqual(stored.length)
    }
  })
})

const T = 1_700_000_000_000
const card = (id: string, columnId: string): Card => ({
  id,
  title: `Card ${id}`,
  columnId,
  moveSeq: 1,
  createdAt: T,
  updatedAt: T
})
const BOARD: BoardData = {
  version: 1,
  revision: 3,
  columns: [
    { id: 'todo', name: 'Todo', rules: [] },
    { id: 'doing', name: 'Doing', rules: [] },
    { id: 'done', name: 'Done', rules: [] }
  ],
  cards: [card('t1', 'todo'), card('d1', 'doing'), card('t2', 'todo'), card('d2', 'doing')],
  runs: []
}
const STORED = columnsOf(BOARD)
const ctx = { now: T, newId: () => 'new-id' }

describe('dropTarget', () => {
  it('is nothing when the card lands where the worker has it, which the worker would refuse', () => {
    expect(dropTarget(STORED, STORED, 't2')).toBeUndefined()
    const away = placeAt(STORED, 't2', { columnId: 'doing', index: 0 })
    const back = placeAt(away, 't2', { columnId: 'todo', index: 1 })
    expect(dropTarget(STORED, back, 't2')).toBeUndefined()
  })

  it('gives a move the worker applies to the order shown', () => {
    for (const columnId of ['todo', 'doing', 'done']) {
      for (let index = 0; index <= 2; index += 1) {
        for (const cardId of ['t1', 't2', 'd1', 'd2']) {
          const shown = placeAt(STORED, cardId, { columnId, index })
          const target = dropTarget(STORED, shown, cardId)
          if (target === undefined) {
            expect(shown).toEqual(STORED)
            continue
          }
          const applied = applyCommand(BOARD, { type: 'card.move', cardId, ...target }, ctx)
          expect(applied.ok && columnsOf(applied.data)).toEqual(shown)
        }
      }
    }
  })

  it('is nothing when the card or the column it is over is gone', () => {
    const shown = placeAt(STORED, 't1', { columnId: 'done', index: 0 })
    expect(dropTarget(STORED.slice(0, 2), shown, 't1')).toBeUndefined()
    const withoutCard = STORED.map((column) => ({
      ...column,
      cardIds: column.cardIds.filter((id) => id !== 't1')
    }))
    expect(dropTarget(withoutCard, shown, 't1')).toBeUndefined()
  })
})

describe('moveFor', () => {
  it('sends the move with a preview that shows the order the person saw', () => {
    const shown = placeAt(STORED, 'd2', { columnId: 'todo', index: 1 })
    const move = moveFor(BOARD, shown, 'd2')
    expect(move?.command).toEqual({
      type: 'card.move',
      cardId: 'd2',
      toColumnId: 'todo',
      toIndex: 1
    })
    expect(move?.preview && columnsOf(move.preview)).toEqual(shown)
    expect(move?.preview?.cards.find((entry) => entry.id === 'd2')?.moveSeq).toBe(2)
  })

  it('sends nothing for a card back where it was', () => {
    expect(moveFor(BOARD, STORED, 'd2')).toBeUndefined()
  })

  it('still sends a move the preview refuses, without a preview', () => {
    // Doing starts a rule, and the queue is full: the worker will refuse and say why.
    const rule = {
      id: 'rule-1',
      name: 'Check',
      enabled: true,
      agent: 'claude',
      prompt: 'Check the card.',
      target: { mode: 'existing' as const, workspaceId: 'ws-1' }
    }
    const queued = Array.from({ length: 200 }, (_, n) => ({
      id: `run-${n}`,
      key: `d1:1:rule-1:${n}`,
      cardId: 'd1',
      columnId: 'doing',
      ruleId: 'rule-1',
      moveSeq: 1,
      attempt: n,
      state: 'queued' as const,
      createdAt: T,
      updatedAt: T
    }))
    const full: BoardData = {
      ...BOARD,
      columns: BOARD.columns.map((entry) =>
        entry.id === 'doing' ? { ...entry, rules: [rule] } : entry
      ),
      runs: queued
    }
    const move = moveFor(full, placeAt(STORED, 't1', { columnId: 'doing', index: 0 }), 't1')
    expect(move?.command).toEqual({
      type: 'card.move',
      cardId: 't1',
      toColumnId: 'doing',
      toIndex: 0
    })
    expect(move?.preview).toBeUndefined()
  })
})

describe('vanished', () => {
  it('is false while the card is still in the column it came from and its target exists', () => {
    expect(vanished(STORED, 't1', 'todo', 'done')).toBe(false)
  })

  it('is true when the card was deleted, moved elsewhere, or the target column is gone', () => {
    const moved = placeAt(STORED, 't1', { columnId: 'doing', index: 0 })
    expect(vanished(moved, 't1', 'todo', 'todo')).toBe(true)
    expect(vanished(STORED, 'gone', 'todo', 'todo')).toBe(true)
    expect(vanished(STORED.slice(0, 2), 't1', 'todo', 'done')).toBe(true)
  })
})

describe('previewOf and isPreviewId', () => {
  it("marks a card only the preview has, never one of the worker's", () => {
    const board: BoardData = {
      version: 1,
      revision: 1,
      columns: [{ id: 'todo', name: 'Todo', rules: [] }],
      cards: [],
      runs: []
    }
    const preview = previewOf(board, { type: 'card.add', columnId: 'todo', title: 'Ship it' })
    const added = preview?.cards[0]?.id ?? ''
    expect(isPreviewId(added)).toBe(true)
    expect(isPreviewId('card-notes')).toBe(false)
    expect(previewOf(board, { type: 'card.add', columnId: 'gone', title: 'Ship it' })).toBe(
      undefined
    )
  })
})
