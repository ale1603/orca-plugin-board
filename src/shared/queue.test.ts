import { describe, expect, it } from 'vitest'
import { LIMITS } from './limits'
import {
  checkQueueRoom,
  enqueueForMove,
  isRuleFree,
  launchKey,
  nextToLaunch,
  pruneRuns
} from './queue'
import { applied, board, card, refused, run, testContext } from './test-data'
import type { Run, RunState } from './types'

const ids = (runs: readonly Run[]): string[] => runs.map((entry) => entry.id)
const finished: RunState[] = ['done', 'failed', 'unknown', 'dismissed']

describe('launchKey', () => {
  it('is cardId:moveSeq:ruleId:attempt', () => {
    expect(launchKey({ cardId: 'card-1', moveSeq: 3, ruleId: 'rule-9', attempt: 2 })).toBe(
      'card-1:3:rule-9:2'
    )
  })

  it('differs when any part differs', () => {
    const base = { cardId: 'a', moveSeq: 1, ruleId: 'r', attempt: 0 }
    const keys = [
      launchKey(base),
      launchKey({ ...base, cardId: 'b' }),
      launchKey({ ...base, moveSeq: 2 }),
      launchKey({ ...base, ruleId: 's' }),
      launchKey({ ...base, attempt: 1 })
    ]
    expect(new Set(keys).size).toBe(keys.length)
  })
})

describe('nextToLaunch', () => {
  it('returns nothing when no run is queued', () => {
    expect(nextToLaunch(board())).toEqual([])
    expect(nextToLaunch(board({ runs: [run({ state: 'done' })] }))).toEqual([])
  })

  it('returns only the oldest queued run of each rule, in enqueue order', () => {
    const runs = [
      run({ id: 'run-1', ruleId: 'rule-review' }),
      run({ id: 'run-2', ruleId: 'rule-risks' }),
      run({ id: 'run-3', ruleId: 'rule-review', cardId: 'card-login' }),
      run({ id: 'run-4', ruleId: 'rule-risks', cardId: 'card-login' })
    ]
    expect(ids(nextToLaunch(board({ runs })))).toEqual(['run-1', 'run-2'])
  })

  it.each(['launching', 'running', 'needs-you'] as const)(
    'returns nothing for a rule that has a %s run',
    (state) => {
      const runs = [
        run({ id: 'run-1', state }),
        run({ id: 'run-2', cardId: 'card-login' }),
        run({ id: 'run-3', ruleId: 'rule-risks' })
      ]
      expect(ids(nextToLaunch(board({ runs })))).toEqual(['run-3'])
    }
  )

  it.each(finished)('is not held back by a %s run of the rule', (state) => {
    const runs = [run({ id: 'run-1', state }), run({ id: 'run-2', cardId: 'card-login' })]
    expect(ids(nextToLaunch(board({ runs })))).toContain('run-2')
  })

  it('releases the next run of a rule once the one in flight is over', () => {
    const live = [
      run({ id: 'run-1', state: 'running' }),
      run({ id: 'run-2', cardId: 'card-login' })
    ]
    expect(nextToLaunch(board({ runs: live }))).toEqual([])
    const over = live.map((entry) =>
      entry.id === 'run-1' ? { ...entry, state: 'done' as const } : entry
    )
    expect(ids(nextToLaunch(board({ runs: over })))).toEqual(['run-2'])
  })

  it('never picks the same rule twice, whatever the number of queued runs', () => {
    const runs = Array.from({ length: 20 }, (_, index) =>
      run({ id: `run-${index}`, cardId: `card-${index}` })
    )
    expect(ids(nextToLaunch(board({ runs })))).toEqual(['run-0'])
  })

  it('follows a card moved into a column all the way through the queue', () => {
    const moved = applied(board(), {
      type: 'card.move',
      cardId: 'card-notes',
      toColumnId: 'col-review',
      toIndex: 0
    })
    const first = nextToLaunch(moved.data)
    expect(first.map((entry) => entry.ruleId)).toEqual(['rule-review', 'rule-risks'])
    const started = {
      ...moved.data,
      runs: moved.data.runs.map((entry) => ({ ...entry, state: 'launching' as const }))
    }
    expect(nextToLaunch(started)).toEqual([])
  })
})

describe('a rule runs one at a time', () => {
  const live = (state: RunState) =>
    board({ runs: [run({ id: 'run-1', state }), run({ id: 'run-2' })] })

  it.each(['launching', 'running', 'needs-you'] as const)(
    'is not free while another of its runs is %s',
    (state) => {
      expect(isRuleFree(live(state), 'rule-review', 'run-2')).toBe(false)
    }
  )

  it.each(['queued', 'done', 'failed', 'unknown', 'dismissed'] as const)(
    'is free when the other run is %s, and a run does not count against itself',
    (state) => {
      expect(isRuleFree(live(state), 'rule-review', 'run-2')).toBe(true)
      expect(isRuleFree(live('running'), 'rule-review', 'run-1')).toBe(true)
    }
  )

  it('is free of the runs of other rules', () => {
    expect(isRuleFree(live('running'), 'rule-risks', 'run-2')).toBe(true)
  })
})

describe('the queue has room for a limited number of waiting runs', () => {
  const waiting = (count: number) =>
    board({
      runs: Array.from({ length: count }, (_, index) =>
        run({ id: `wait-${index}`, cardId: `card-${index}`, moveSeq: 2 + index })
      )
    })

  it('takes runs up to the limit, and refuses the ones past it, counting only runs that wait', () => {
    expect(() => checkQueueRoom(waiting(LIMITS.queuedRuns - 2), 2)).not.toThrow()
    expect(() => checkQueueRoom(waiting(LIMITS.queuedRuns - 2), 3)).toThrow(/Too many queued runs/)
    const busy = waiting(LIMITS.queuedRuns - 1)
    const running = { ...busy, runs: [...busy.runs, run({ id: 'x', state: 'running' })] }
    expect(() => checkQueueRoom(running, 1)).not.toThrow()
  })

  it('has nothing to say about no new runs, even over the limit', () => {
    expect(() => checkQueueRoom(waiting(LIMITS.queuedRuns + 5), 0)).not.toThrow()
  })

  it('refuses a move into a column with rules that would pass it, with the words to read', () => {
    const data = waiting(LIMITS.queuedRuns - 1)
    expect(
      refused(data, {
        type: 'card.move',
        cardId: 'card-notes',
        toColumnId: 'col-review',
        toIndex: 0
      })
    ).toBe('Too many queued runs; dismiss some or wait.')
    expect(
      applied(waiting(LIMITS.queuedRuns - 2), {
        type: 'card.move',
        cardId: 'card-notes',
        toColumnId: 'col-review',
        toIndex: 0
      }).queued
    ).toHaveLength(2)
  })
})

describe('enqueueForMove', () => {
  it('queues the enabled rules using the current moveSeq of the card', () => {
    const data = board({ cards: [card({ moveSeq: 5, columnId: 'col-review' })] })
    const result = enqueueForMove(data, 'card-notes', 'col-review', testContext())
    expect(result.queued).toEqual(['id-1', 'id-2'])
    expect(result.data.runs.map((entry) => entry.key)).toEqual([
      'card-notes:5:rule-review:0',
      'card-notes:5:rule-risks:0'
    ])
    expect(result.data.runs[0]).toMatchObject({
      columnId: 'col-review',
      attempt: 0,
      state: 'queued'
    })
  })

  it('appends after the runs already there and does not change the input', () => {
    const existing = run({ id: 'run-0', state: 'done' })
    const data = board({ runs: [existing] })
    const result = enqueueForMove(data, 'card-notes', 'col-review', testContext())
    expect(result.data.runs[0]).toEqual(existing)
    expect(data.runs).toEqual([existing])
  })

  it('throws for an unknown card or column', () => {
    expect(() => enqueueForMove(board(), 'card-nope', 'col-review', testContext())).toThrow(
      'Card not found.'
    )
    expect(() => enqueueForMove(board(), 'card-notes', 'col-nope', testContext())).toThrow(
      'Column not found.'
    )
  })
})

describe('pruneRuns', () => {
  const history = (count: number, state: RunState = 'done', cardId = 'card-notes'): Run[] =>
    Array.from({ length: count }, (_, index) =>
      run({ id: `${cardId}-run-${index}`, cardId, state, attempt: index })
    )

  it('keeps the latest runs of a card up to the history limit, by position', () => {
    const data = board({ runs: history(LIMITS.historyPerCard + 5) })
    const kept = pruneRuns(data).runs
    expect(kept).toHaveLength(LIMITS.historyPerCard)
    expect(kept[0]?.id).toBe('card-notes-run-5')
    expect(kept.at(-1)?.id).toBe(`card-notes-run-${LIMITS.historyPerCard + 4}`)
  })

  it.each(finished)('counts a %s run as history', (state) => {
    const data = board({ runs: history(LIMITS.historyPerCard + 1, state) })
    expect(pruneRuns(data).runs).toHaveLength(LIMITS.historyPerCard)
  })

  it('never prunes a queued or in-flight run, however old', () => {
    const open: RunState[] = ['queued', 'launching', 'running', 'needs-you']
    const oldest = open.map((state) => run({ id: `open-${state}`, ruleId: `rule-${state}`, state }))
    const data = board({ runs: [...oldest, ...history(LIMITS.historyPerCard + 10)] })
    const kept = pruneRuns(data).runs
    expect(ids(kept.filter((entry) => entry.id.startsWith('open-')))).toEqual(
      open.map((state) => `open-${state}`)
    )
    expect(kept).toHaveLength(LIMITS.historyPerCard + open.length)
  })

  it('counts each card on its own', () => {
    const data = board({
      runs: [
        ...history(LIMITS.historyPerCard + 3, 'done', 'card-notes'),
        ...history(LIMITS.historyPerCard - 10, 'failed', 'card-login')
      ]
    })
    const kept = pruneRuns(data).runs
    expect(kept.filter((entry) => entry.cardId === 'card-notes')).toHaveLength(
      LIMITS.historyPerCard
    )
    expect(kept.filter((entry) => entry.cardId === 'card-login')).toHaveLength(
      LIMITS.historyPerCard - 10
    )
  })

  it('drops finished runs of a card that is gone but keeps its open ones', () => {
    const data = board({
      runs: [
        run({ id: 'run-done', cardId: 'card-gone', state: 'done' }),
        run({ id: 'run-live', cardId: 'card-gone', state: 'running' }),
        run({ id: 'run-queued', cardId: 'card-gone' })
      ]
    })
    expect(ids(pruneRuns(data).runs)).toEqual(['run-live', 'run-queued'])
  })

  it('returns the same object when there is nothing to prune', () => {
    const data = board({ runs: history(3) })
    expect(pruneRuns(data)).toBe(data)
  })

  it('does not change its input', () => {
    const data = board({ runs: history(LIMITS.historyPerCard + 2) })
    const before = structuredClone(data)
    pruneRuns(data)
    expect(data).toEqual(before)
  })
})
