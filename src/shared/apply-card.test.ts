import { describe, expect, it } from 'vitest'
import { LIMITS } from './limits'
import {
  applied,
  board,
  card,
  idsIn,
  refused,
  rule,
  run,
  testContext,
  withRules
} from './test-data'

describe('card.add', () => {
  it('appends the card to the bottom of its column, trimmed, with moveSeq 1', () => {
    const { data } = applied(board(), {
      type: 'card.add',
      columnId: 'col-todo',
      title: '  Plan the sprint '
    })
    expect(idsIn(data, 'col-todo')).toEqual(['card-notes', 'card-login', 'id-1'])
    expect(data.cards.at(-1)).toEqual({
      id: 'id-1',
      title: 'Plan the sprint',
      columnId: 'col-todo',
      moveSeq: 1,
      createdAt: 1000,
      updatedAt: 1000
    })
  })

  it('queues one run per enabled rule of the column it is created in', () => {
    const { data, queued } = applied(board(), {
      type: 'card.add',
      columnId: 'col-review',
      title: 'Ship it'
    })
    expect(queued).toEqual(['id-2', 'id-3'])
    expect(data.runs.map((entry) => [entry.id, entry.ruleId, entry.state, entry.key])).toEqual([
      ['id-2', 'rule-review', 'queued', 'id-1:1:rule-review:0'],
      ['id-3', 'rule-risks', 'queued', 'id-1:1:rule-risks:0']
    ])
  })

  it('queues nothing in a column without rules, or whose rules are all disabled', () => {
    expect(
      applied(board(), { type: 'card.add', columnId: 'col-done', title: 'x' }).data.runs
    ).toEqual([])
    const quiet = withRules(board(), 'col-done', [rule({ enabled: false })])
    expect(applied(quiet, { type: 'card.add', columnId: 'col-done', title: 'x' }).queued).toEqual(
      []
    )
  })

  it('collapses newlines and runs of spaces in the title to one line', () => {
    const { data } = applied(board(), {
      type: 'card.add',
      columnId: 'col-todo',
      title: 'First\nSecond \t  Third'
    })
    expect(data.cards.at(-1)?.title).toBe('First Second Third')
  })

  it('refuses an unknown column, an empty title and a title over the limit', () => {
    expect(refused(board(), { type: 'card.add', columnId: 'col-nope', title: 'x' })).toBe(
      'Column not found.'
    )
    expect(refused(board(), { type: 'card.add', columnId: 'col-todo', title: ' \n ' })).toBe(
      'The card title cannot be empty.'
    )
    expect(
      refused(board(), { type: 'card.add', columnId: 'col-todo', title: 'x'.repeat(301) })
    ).toBe('The card title is too long (at most 300 characters).')
  })

  it('accepts a title of exactly the limit', () => {
    const title = 'x'.repeat(LIMITS.title)
    const { data } = applied(board(), { type: 'card.add', columnId: 'col-todo', title })
    expect(data.cards.at(-1)?.title).toBe(title)
  })

  it('refuses a card past the board limit', () => {
    const full = board({
      cards: Array.from({ length: LIMITS.cards }, (_, index) => card({ id: `card-${index}` }))
    })
    expect(refused(full, { type: 'card.add', columnId: 'col-todo', title: 'x' })).toBe(
      `The board is full (at most ${LIMITS.cards} cards).`
    )
  })
})

describe('the title of a card', () => {
  it.each([
    ['ESC', 'Fix \u001b[31mred'],
    ['a null', 'Fix\u0000it'],
    ['a text-direction override', 'Fix \u202eit'],
    ['a direction mark', 'Fix \u200fit'],
    ['a line separator control', 'Fix\u0085it']
  ])('is refused when it holds %s, on add and on rename', (_what, title) => {
    const message = /control characters/
    expect(refused(board(), { type: 'card.add', columnId: 'col-todo', title })).toMatch(message)
    expect(refused(board(), { type: 'card.rename', cardId: 'card-notes', title })).toMatch(message)
  })

  it('keeps what only looks unusual: accents, CJK, emoji with joiners', () => {
    const title = '修复 déjà vu 👨\u200d👩\u200d👧'
    const { data } = applied(board(), { type: 'card.add', columnId: 'col-todo', title })
    expect(data.cards.at(-1)?.title).toBe(title)
  })
})

describe('card.rename', () => {
  it('changes only that title and its updatedAt', () => {
    const { data } = applied(board(), {
      type: 'card.rename',
      cardId: 'card-login',
      title: ' Fix the login test '
    })
    expect(data.cards.map((entry) => [entry.id, entry.title, entry.updatedAt])).toEqual([
      ['card-notes', 'Write the release notes', 1],
      ['card-login', 'Fix the login test', 1000],
      ['card-guide', 'Update the install guide', 1]
    ])
  })

  it('refuses an unknown card, an empty title and an over-long title', () => {
    expect(refused(board(), { type: 'card.rename', cardId: 'card-nope', title: 'x' })).toBe(
      'Card not found.'
    )
    expect(refused(board(), { type: 'card.rename', cardId: 'card-notes', title: '' })).toMatch(
      /empty/
    )
    expect(
      refused(board(), { type: 'card.rename', cardId: 'card-notes', title: 'x'.repeat(301) })
    ).toMatch(/too long/)
  })
})

describe('card.move', () => {
  const toReview = { type: 'card.move', cardId: 'card-notes', toColumnId: 'col-review', toIndex: 0 }

  it('moves the card into another column, raises moveSeq and queues the enabled rules', () => {
    const { data, queued } = applied(board(), toReview)
    expect(data.cards.find((entry) => entry.id === 'card-notes')).toMatchObject({
      columnId: 'col-review',
      moveSeq: 2,
      updatedAt: 1000
    })
    expect(queued).toEqual(['id-1', 'id-2'])
    expect(data.runs.map((entry) => entry.key)).toEqual([
      'card-notes:2:rule-review:0',
      'card-notes:2:rule-risks:0'
    ])
    expect(data.runs.every((entry) => entry.state === 'queued')).toBe(true)
  })

  it('lands at the requested index and leaves the other columns in order', () => {
    const crowded = board({
      cards: [
        ...board().cards,
        card({ id: 'card-a', title: 'A', columnId: 'col-review' }),
        card({ id: 'card-b', title: 'B', columnId: 'col-review' })
      ]
    })
    const { data } = applied(crowded, { ...toReview, toIndex: 1 })
    expect(idsIn(data, 'col-review')).toEqual(['card-a', 'card-notes', 'card-b'])
    expect(idsIn(data, 'col-todo')).toEqual(['card-login'])
    expect(idsIn(data, 'col-doing')).toEqual(['card-guide'])
  })

  it('accepts the end of the column as an index, and an empty column', () => {
    const crowded = board({
      cards: [...board().cards, card({ id: 'card-a', columnId: 'col-review' })]
    })
    expect(idsIn(applied(crowded, { ...toReview, toIndex: 1 }).data, 'col-review')).toEqual([
      'card-a',
      'card-notes'
    ])
    const toDone = { ...toReview, toColumnId: 'col-done' }
    expect(idsIn(applied(board(), toDone).data, 'col-done')).toEqual(['card-notes'])
  })

  it('reorders inside a column without raising moveSeq or queueing anything', () => {
    const inReview = board({
      cards: [
        card({ id: 'card-a', columnId: 'col-review', moveSeq: 3 }),
        card({ id: 'card-b', columnId: 'col-review', moveSeq: 4 })
      ]
    })
    const { data, queued } = applied(inReview, {
      type: 'card.move',
      cardId: 'card-b',
      toColumnId: 'col-review',
      toIndex: 0
    })
    expect(idsIn(data, 'col-review')).toEqual(['card-b', 'card-a'])
    expect(data.cards.map((entry) => entry.moveSeq).sort()).toEqual([3, 4])
    expect(queued).toEqual([])
    expect(data.runs).toEqual([])
  })

  it('refuses a move to the index the card already has', () => {
    expect(
      refused(board(), {
        type: 'card.move',
        cardId: 'card-login',
        toColumnId: 'col-todo',
        toIndex: 1
      })
    ).toBe('The card is already there.')
  })

  it('refuses an index past the end of the column', () => {
    expect(refused(board(), { ...toReview, toIndex: 1 })).toBe(
      'That position does not exist in the column.'
    )
    expect(
      refused(board(), {
        type: 'card.move',
        cardId: 'card-notes',
        toColumnId: 'col-todo',
        toIndex: 2
      })
    ).toBe('That position does not exist in the column.')
  })

  it('refuses an unknown card or column', () => {
    expect(refused(board(), { ...toReview, cardId: 'card-nope' })).toBe('Card not found.')
    expect(refused(board(), { ...toReview, toColumnId: 'col-nope' })).toBe('Column not found.')
  })

  it('queues nothing when the target column has only disabled rules', () => {
    const quiet = withRules(board(), 'col-done', [rule({ enabled: false })])
    const { queued } = applied(quiet, { ...toReview, toColumnId: 'col-done' })
    expect(queued).toEqual([])
  })

  it('raises moveSeq on every entry, so every run of a card and rule has its own key', () => {
    const away = { ...toReview, toColumnId: 'col-todo' }
    const ctx = testContext()
    let data = applied(board(), toReview, ctx).data
    data = applied(data, away, ctx).data
    data = applied(data, toReview, ctx).data
    expect(data.cards.find((entry) => entry.id === 'card-notes')?.moveSeq).toBe(4)
    const keys = data.runs.map((entry) => entry.key)
    expect(keys).toHaveLength(4)
    expect(new Set(keys).size).toBe(4)
  })
})

describe('card.delete', () => {
  it('removes the card and no other', () => {
    const { data } = applied(board(), { type: 'card.delete', cardId: 'card-notes' })
    expect(data.cards.map((entry) => entry.id)).toEqual(['card-login', 'card-guide'])
  })

  it('drops its queued runs but not those of other cards', () => {
    const data = board({
      runs: [run({ id: 'run-1' }), run({ id: 'run-2', cardId: 'card-login', ruleId: 'rule-risks' })]
    })
    const next = applied(data, { type: 'card.delete', cardId: 'card-notes' }).data
    expect(next.runs.map((entry) => entry.id)).toEqual(['run-2'])
  })

  // The run would hold its rule with no card left to dismiss it from.
  it.each(['launching', 'running', 'needs-you'] as const)(
    'refuses while the card has a %s run, and says how to go on',
    (state) => {
      const data = board({ runs: [run({ state })] })
      expect(refused(data, { type: 'card.delete', cardId: 'card-notes' })).toBe(
        'This card has a run in progress. Dismiss it under Runs in the card first.'
      )
    }
  )

  it('is not held by the open run of another card, nor by its own ended runs', () => {
    const data = board({
      runs: [
        run({ id: 'run-1', state: 'unknown' }),
        run({ id: 'run-2', state: 'dismissed', ruleId: 'rule-risks' }),
        run({ id: 'run-3', state: 'running', cardId: 'card-login' })
      ]
    })
    const next = applied(data, { type: 'card.delete', cardId: 'card-notes' }).data
    expect(next.runs.map((entry) => entry.id)).toEqual(['run-3'])
  })

  it('drops the finished runs of the deleted card, which are history of nothing', () => {
    const data = board({
      runs: [
        run({ id: 'run-1', state: 'done' }),
        run({ id: 'run-2', state: 'failed', cardId: 'card-login' })
      ]
    })
    const next = applied(data, { type: 'card.delete', cardId: 'card-notes' }).data
    expect(next.runs.map((entry) => entry.id)).toEqual(['run-2'])
  })

  it('refuses an unknown card', () => {
    expect(refused(board(), { type: 'card.delete', cardId: 'card-nope' })).toBe('Card not found.')
  })
})
