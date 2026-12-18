import { describe, expect, it } from 'vitest'
import { applyCommand } from '../shared/commands'
import { board, card, run, testContext } from '../shared/test-data'
import type { BoardData } from '../shared/types'
import {
  deleteColumnCommand,
  deleteColumnPlan,
  droppedRuns,
  runsQueuedByMove,
  type CardsChoice
} from './delete-column'

const queuedAfter = (data: BoardData, columnId: string, choice: CardsChoice): number => {
  const result = applyCommand(data, deleteColumnCommand(columnId, choice), testContext())
  if (!result.ok) {
    throw new Error(result.error)
  }
  return result.data.runs.filter((entry) => entry.state === 'queued').length
}

describe('deleteColumnPlan', () => {
  it('offers the column before first, every other column as a target, and counts the cards', () => {
    const plan = deleteColumnPlan(board(), 'col-doing')
    expect(plan?.cards).toBe(1)
    expect(plan?.defaultTarget).toBe('col-todo')
    expect(plan?.targets.map((column) => column.id)).toEqual(['col-todo', 'col-review', 'col-done'])
  })

  it('offers the column after for the first column', () => {
    expect(deleteColumnPlan(board(), 'col-todo')?.defaultTarget).toBe('col-doing')
  })

  it('has no target for the only column, and nothing for a column that is gone', () => {
    const only = board({ columns: [{ id: 'col-todo', name: 'Todo', rules: [] }] })
    expect(deleteColumnPlan(only, 'col-todo')).toMatchObject({
      targets: [],
      defaultTarget: undefined
    })
    expect(deleteColumnPlan(board(), 'col-gone')).toBeUndefined()
  })
})

describe('deleteColumnCommand', () => {
  it('moves the cards or deletes them, as the worker reads it', () => {
    const moved = applyCommand(
      board(),
      deleteColumnCommand('col-todo', { cards: 'move', to: 'col-done' }),
      testContext()
    )
    expect(
      moved.ok && moved.data.cards.filter((entry) => entry.columnId === 'col-done').length
    ).toBe(2)
    const deleted = applyCommand(
      board(),
      deleteColumnCommand('col-todo', { cards: 'delete' }),
      testContext()
    )
    expect(deleted.ok && deleted.data.cards.map((entry) => entry.id)).toEqual(['card-guide'])
  })
})

describe('droppedRuns and runsQueuedByMove agree with the worker', () => {
  const data = board({
    cards: [
      card({ id: 'card-a', columnId: 'col-review' }),
      card({ id: 'card-b', columnId: 'col-review' }),
      card({ id: 'card-c', columnId: 'col-todo' })
    ],
    runs: [
      run({ id: 'run-1', cardId: 'card-a', ruleId: 'rule-review' }),
      run({ id: 'run-2', cardId: 'card-c', ruleId: 'rule-risks' }),
      run({ id: 'run-3', cardId: 'card-a', ruleId: 'rule-other', columnId: 'col-todo' }),
      // Ended, so not counted; a run in progress would make the worker refuse to delete card-b.
      run({ id: 'run-4', cardId: 'card-b', ruleId: 'rule-review', state: 'done' })
    ]
  })

  it("counts the queued runs of the column's rules, and the cards' own when they go too", () => {
    expect(droppedRuns(data, 'col-review', { cards: 'move', to: 'col-todo' })).toBe(2)
    expect(droppedRuns(data, 'col-review', { cards: 'delete' })).toBe(3)
    expect(queuedAfter(data, 'col-review', { cards: 'move', to: 'col-todo' })).toBe(3 - 2)
    expect(queuedAfter(data, 'col-review', { cards: 'delete' })).toBe(3 - 3)
  })

  it('counts one run per moved card for each rule of the target that is on', () => {
    expect(runsQueuedByMove(data, 'col-todo', 'col-review')).toBe(2)
    expect(runsQueuedByMove(data, 'col-review', 'col-todo')).toBe(0)
    expect(queuedAfter(data, 'col-todo', { cards: 'move', to: 'col-review' })).toBe(3 + 2)
  })
})
