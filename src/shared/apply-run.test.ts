import { describe, expect, it } from 'vitest'
import { LIMITS } from './limits'
import { applied, board, refused, rule, run, testContext, withRules } from './test-data'
import type { Run } from './types'

const retry = (runId: string) => ({ type: 'run.retry', runId })

describe('run.retry', () => {
  it.each(['failed', 'unknown'] as const)('queues a new attempt of a %s run', (state) => {
    const failed = run({
      state,
      terminalId: 'term-1',
      workspaceId: 'ws-9',
      message: 'The agent stopped.'
    })
    const { data, queued } = applied(board({ runs: [failed] }), retry('run-1'))
    expect(queued).toEqual(['id-1'])
    expect(data.runs[0]).toEqual(failed)
    expect(data.runs[1]).toEqual({
      id: 'id-1',
      key: 'card-notes:1:rule-review:1',
      cardId: 'card-notes',
      columnId: 'col-review',
      ruleId: 'rule-review',
      attempt: 1,
      moveSeq: 1,
      state: 'queued',
      createdAt: 1000,
      updatedAt: 1000
    })
  })

  it.each(['queued', 'launching', 'running', 'needs-you', 'done', 'dismissed'] as const)(
    'refuses a %s run',
    (state) => {
      expect(refused(board({ runs: [run({ state })] }), retry('run-1'))).toBe(
        'Only failed or unknown runs can be retried.'
      )
    }
  )

  it('numbers the attempt one past the highest of that card and rule, across moves', () => {
    const earlier = run({ id: 'run-0', moveSeq: 1, attempt: 4, state: 'done' })
    const second = run({ id: 'run-1', moveSeq: 3, attempt: 2, state: 'failed' })
    const other = run({ id: 'run-2', moveSeq: 3, attempt: 7, ruleId: 'rule-risks', state: 'done' })
    const { data } = applied(board({ runs: [earlier, second, other] }), retry('run-1'))
    expect(data.runs.at(-1)).toMatchObject({
      attempt: 5,
      moveSeq: 3,
      key: 'card-notes:3:rule-review:5'
    })
  })

  it('gives every retry of a card and rule its own key', () => {
    const ctx = testContext()
    let data = board({ runs: [run({ state: 'failed' })] })
    const keys = [data.runs[0]?.key]
    for (let round = 0; round < 3; round += 1) {
      const last = data.runs.at(-1)
      data = applied(data, retry(last?.id ?? ''), ctx).data
      data = {
        ...data,
        runs: data.runs.map((entry, index) =>
          index === data.runs.length - 1 ? { ...entry, state: 'failed' as const } : entry
        )
      }
      keys.push(data.runs.at(-1)?.key)
    }
    expect(keys).toEqual([
      'card-notes:1:rule-review:0',
      'card-notes:1:rule-review:1',
      'card-notes:1:rule-review:2',
      'card-notes:1:rule-review:3'
    ])
  })

  it('refuses a run that was already retried, so a double click queues one retry', () => {
    const first = applied(board({ runs: [run({ state: 'failed' })] }), retry('run-1'))
    expect(refused(first.data, retry('run-1'))).toBe('This run was already retried.')
  })

  it('still lets a failed run of a later move be retried', () => {
    const runs: Run[] = [
      run({ id: 'run-old', moveSeq: 1, attempt: 0, state: 'failed' }),
      run({ id: 'run-new', moveSeq: 2, attempt: 0, state: 'failed' })
    ]
    const { data } = applied(board({ runs }), retry('run-new'))
    expect(data.runs.at(-1)?.key).toBe('card-notes:2:rule-review:1')
  })

  it('refuses when the run, its card or its rule no longer exists', () => {
    expect(refused(board(), retry('run-nope'))).toBe('Run not found.')
    expect(
      refused(board({ runs: [run({ state: 'failed', cardId: 'card-gone' })] }), retry('run-1'))
    ).toBe('Card not found.')
    expect(
      refused(board({ runs: [run({ state: 'failed', ruleId: 'rule-gone' })] }), retry('run-1'))
    ).toBe('Rule not found.')
  })
})

describe('run.dismiss', () => {
  it.each(['queued', 'launching', 'running', 'needs-you', 'done', 'failed', 'unknown'] as const)(
    'dismisses a %s run',
    (state) => {
      const { data } = applied(board({ runs: [run({ state })] }), {
        type: 'run.dismiss',
        runId: 'run-1'
      })
      expect(data.runs[0]).toMatchObject({ state: 'dismissed', updatedAt: 1000 })
    }
  )

  it('changes only that run', () => {
    const runs = [run({ id: 'run-1' }), run({ id: 'run-2', ruleId: 'rule-risks' })]
    const { data } = applied(board({ runs }), { type: 'run.dismiss', runId: 'run-2' })
    expect(data.runs[0]).toEqual(runs[0])
    expect(data.runs[1]?.state).toBe('dismissed')
  })

  it('refuses an unknown run and a run that is already dismissed', () => {
    expect(refused(board(), { type: 'run.dismiss', runId: 'run-nope' })).toBe('Run not found.')
    expect(
      refused(board({ runs: [run({ state: 'dismissed' })] }), {
        type: 'run.dismiss',
        runId: 'run-1'
      })
    ).toBe('This run is already dismissed.')
  })
})

describe('run.retry, and the rule and the queue', () => {
  it('refuses a retry when the rule is off, so the new run is not dismissed the moment it starts', () => {
    const off = withRules(board({ runs: [run({ state: 'failed' })] }), 'col-review', [
      rule({ enabled: false })
    ])
    expect(refused(off, retry('run-1'))).toBe('The rule is off; turn it on to retry.')
  })

  it('refuses a retry when the queue is full, and allows it with one place free', () => {
    const waiting = (count: number) =>
      Array.from({ length: count }, (_, index) =>
        run({ id: `wait-${index}`, cardId: `card-${index}`, attempt: 0, moveSeq: 2 + index })
      )
    const failed = run({ id: 'failed-run', state: 'failed', attempt: 0 })
    const full = board({ runs: [failed, ...waiting(LIMITS.queuedRuns)] })
    expect(refused(full, retry('failed-run'))).toBe('Too many queued runs; dismiss some or wait.')
    const room = board({ runs: [failed, ...waiting(LIMITS.queuedRuns - 1)] })
    expect(applied(room, retry('failed-run')).queued).toHaveLength(1)
  })
})
