import { describe, expect, it } from 'vitest'
import { LIMITS } from './limits'
import { applied, board, idsIn, refused, rule, run, testContext, withRules } from './test-data'
import type { Column } from './types'

const names = (columns: readonly Column[]): string[] => columns.map((column) => column.name)

describe('column.add', () => {
  it('appends an empty column with a new id', () => {
    const { data } = applied(board(), { type: 'column.add', name: ' Blocked ' })
    expect(data.columns.at(-1)).toEqual({ id: 'id-1', name: 'Blocked', rules: [] })
    expect(names(data.columns)).toEqual(['Todo', 'Doing', 'Review', 'Done', 'Blocked'])
  })

  it('refuses a name that is empty, over the limit, or taken in any letter case', () => {
    expect(refused(board(), { type: 'column.add', name: '  ' })).toBe(
      'The column name cannot be empty.'
    )
    expect(
      refused(board(), { type: 'column.add', name: 'x'.repeat(LIMITS.columnName + 1) })
    ).toMatch(/too long/)
    expect(refused(board(), { type: 'column.add', name: 'rEVIEW' })).toBe(
      'A column with that name already exists.'
    )
  })

  it('refuses a column past the board limit', () => {
    const many = board({
      columns: Array.from({ length: LIMITS.columns }, (_, index) => ({
        id: `col-${index}`,
        name: `Column ${index}`,
        rules: []
      }))
    })
    expect(refused(many, { type: 'column.add', name: 'One more' })).toBe(
      'The board is full (at most 50 columns).'
    )
  })
})

describe('column.rename', () => {
  it('renames only that column and keeps its rules', () => {
    const { data } = applied(board(), {
      type: 'column.rename',
      columnId: 'col-review',
      name: 'QA'
    })
    expect(names(data.columns)).toEqual(['Todo', 'Doing', 'QA', 'Done'])
    expect(data.columns[2]?.rules).toHaveLength(3)
  })

  it('allows changing only the letter case of its own name', () => {
    const { data } = applied(board(), { type: 'column.rename', columnId: 'col-todo', name: 'TODO' })
    expect(data.columns[0]?.name).toBe('TODO')
  })

  it('refuses a name another column has, an empty name and an unknown column', () => {
    expect(refused(board(), { type: 'column.rename', columnId: 'col-todo', name: 'done' })).toBe(
      'A column with that name already exists.'
    )
    expect(refused(board(), { type: 'column.rename', columnId: 'col-todo', name: '' })).toMatch(
      /empty/
    )
    expect(refused(board(), { type: 'column.rename', columnId: 'col-nope', name: 'x' })).toBe(
      'Column not found.'
    )
  })
})

describe('column.move', () => {
  it('moves a column to the requested index', () => {
    const { data } = applied(board(), { type: 'column.move', columnId: 'col-done', toIndex: 1 })
    expect(names(data.columns)).toEqual(['Todo', 'Done', 'Doing', 'Review'])
    const toEnd = applied(board(), { type: 'column.move', columnId: 'col-todo', toIndex: 3 }).data
    expect(names(toEnd.columns)).toEqual(['Doing', 'Review', 'Done', 'Todo'])
  })

  it('does not touch cards or runs', () => {
    const before = board({ runs: [run()] })
    const { data } = applied(before, { type: 'column.move', columnId: 'col-done', toIndex: 0 })
    expect(data.cards).toEqual(before.cards)
    expect(data.runs).toEqual(before.runs)
  })

  it('refuses the index it already has, one past the end, and an unknown column', () => {
    expect(refused(board(), { type: 'column.move', columnId: 'col-doing', toIndex: 1 })).toBe(
      'The column is already there.'
    )
    expect(refused(board(), { type: 'column.move', columnId: 'col-doing', toIndex: 4 })).toBe(
      'That position does not exist on the board.'
    )
    expect(refused(board(), { type: 'column.move', columnId: 'col-nope', toIndex: 0 })).toBe(
      'Column not found.'
    )
  })
})

describe('column.delete', () => {
  it('deletes an empty column', () => {
    const { data } = applied(board(), { type: 'column.delete', columnId: 'col-done' })
    expect(names(data.columns)).toEqual(['Todo', 'Doing', 'Review'])
  })

  it('refuses to delete the last column', () => {
    const single = board({ columns: [{ id: 'col-todo', name: 'Todo', rules: [] }] })
    expect(refused(single, { type: 'column.delete', columnId: 'col-todo' })).toBe(
      'The last column cannot be deleted.'
    )
  })

  it('refuses an unknown column, an unknown destination and the column itself as destination', () => {
    expect(refused(board(), { type: 'column.delete', columnId: 'col-nope' })).toBe(
      'Column not found.'
    )
    expect(
      refused(board(), { type: 'column.delete', columnId: 'col-todo', moveCardsTo: 'col-nope' })
    ).toBe('Column not found.')
    expect(
      refused(board(), { type: 'column.delete', columnId: 'col-todo', moveCardsTo: 'col-todo' })
    ).toBe('The cards cannot be moved into the column being deleted.')
  })

  it('without a destination deletes the cards and their queued runs', () => {
    const data = board({
      runs: [
        run({ id: 'run-queued' }),
        run({ id: 'run-other', cardId: 'card-guide', ruleId: 'rule-risks' })
      ]
    })
    const next = applied(data, { type: 'column.delete', columnId: 'col-todo' }).data
    expect(next.cards.map((entry) => entry.id)).toEqual(['card-guide'])
    expect(next.runs.map((entry) => entry.id)).toEqual(['run-other'])
  })

  it.each(['launching', 'running', 'needs-you'] as const)(
    'without a destination refuses while one of the cards has a %s run',
    (state) => {
      const data = board({ runs: [run({ id: 'run-live', state, cardId: 'card-login' })] })
      expect(refused(data, { type: 'column.delete', columnId: 'col-todo' })).toBe(
        '“Fix the flaky login test” has a run in progress. Dismiss it under Runs in that card first, or move the cards to another column.'
      )
    }
  )

  it('with a destination moves a card whose run is in progress, and the run goes on', () => {
    const data = board({ runs: [run({ id: 'run-live', state: 'running' })] })
    const next = applied(
      data,
      { type: 'column.delete', columnId: 'col-todo', moveCardsTo: 'col-doing' },
      testContext()
    ).data
    expect(idsIn(next, 'col-doing')).toEqual(['card-guide', 'card-notes', 'card-login'])
    expect(next.runs.map((entry) => entry.id)).toEqual(['run-live'])
  })

  it('with a destination moves the cards to its bottom, in order, as a move into it', () => {
    const { data, queued } = applied(board(), {
      type: 'column.delete',
      columnId: 'col-todo',
      moveCardsTo: 'col-review'
    })
    expect(names(data.columns)).toEqual(['Doing', 'Review', 'Done'])
    expect(idsIn(data, 'col-review')).toEqual(['card-notes', 'card-login'])
    expect(
      data.cards.filter((entry) => entry.columnId === 'col-review').map((e) => e.moveSeq)
    ).toEqual([2, 2])
    expect(queued).toHaveLength(4)
    expect(data.runs.map((entry) => entry.key)).toEqual([
      'card-notes:2:rule-review:0',
      'card-notes:2:rule-risks:0',
      'card-login:2:rule-review:0',
      'card-login:2:rule-risks:0'
    ])
  })

  it('with a destination appends after the cards already there', () => {
    const { data } = applied(board(), {
      type: 'column.delete',
      columnId: 'col-todo',
      moveCardsTo: 'col-doing'
    })
    expect(idsIn(data, 'col-doing')).toEqual(['card-guide', 'card-notes', 'card-login'])
    expect(data.runs).toEqual([])
  })

  it('drops the runs still waiting on the rules of the deleted column, and keeps in-flight ones', () => {
    const triage = rule({ id: 'rule-triage', name: 'Triage' })
    const data = withRules(
      board({
        runs: [
          run({ id: 'run-queued', ruleId: 'rule-triage', columnId: 'col-todo' }),
          run({ id: 'run-live', ruleId: 'rule-triage', columnId: 'col-todo', state: 'running' }),
          run({ id: 'run-elsewhere', ruleId: 'rule-risks', cardId: 'card-guide' })
        ]
      }),
      'col-todo',
      [triage]
    )
    const next = applied(
      data,
      { type: 'column.delete', columnId: 'col-todo', moveCardsTo: 'col-doing' },
      testContext()
    ).data
    expect(next.runs.map((entry) => entry.id)).toEqual(['run-live', 'run-elsewhere'])
  })

  it('leaves the cards of other columns alone', () => {
    const { data } = applied(board(), {
      type: 'column.delete',
      columnId: 'col-todo',
      moveCardsTo: 'col-review'
    })
    expect(data.cards.find((entry) => entry.id === 'card-guide')).toEqual(
      board().cards.find((entry) => entry.id === 'card-guide')
    )
  })
})
