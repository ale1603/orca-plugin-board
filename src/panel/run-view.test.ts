import { describe, expect, it } from 'vitest'
import { applyCommand } from '../shared/commands'
import { board, run, testContext, withRules, rule } from '../shared/test-data'
import type { BoardData, RunState } from '../shared/types'
import { dismissHelp, historyOf, retryOf, runChip, runHelp, runNews } from './run-view'

const STATES: RunState[] = [
  'queued',
  'launching',
  'running',
  'needs-you',
  'done',
  'failed',
  'unknown',
  'dismissed'
]

const withRuns = (runs: BoardData['runs'], data = board()): BoardData => ({ ...data, runs })

describe('runChip', () => {
  it('is empty for a card without runs', () => {
    expect(runChip(board(), [], 'card-notes')).toEqual({ state: 'none', text: '' })
  })

  it('explains each rule’s latest run, with the worker’s message when there is one', () => {
    const runs = [
      run({
        id: 'a',
        ruleId: 'rule-review',
        state: 'failed',
        message: 'The agent is not installed.'
      }),
      run({ id: 'b', ruleId: 'rule-risks', state: 'running' }),
      run({ id: 'c', ruleId: 'rule-gone', state: 'queued' }),
      run({ id: 'd', cardId: 'card-login', state: 'done' })
    ]
    expect(runChip(withRuns(runs), runs, 'card-notes')).toEqual({
      state: 'running',
      text: [
        'Review: Failed. The agent is not installed.',
        `Risks: Running. ${runHelp('running')}`,
        `A deleted rule: Queued. ${runHelp('queued')}`
      ].join('\n')
    })
  })

  it('leaves out a rule whose latest run was dismissed', () => {
    const runs = [
      run({ id: 'a', state: 'failed' }),
      run({ id: 'b', attempt: 1, state: 'dismissed' })
    ]
    expect(runChip(withRuns(runs), runs, 'card-notes')).toEqual({ state: 'none', text: '' })
  })

  it('shows launching as its own state', () => {
    const runs = [run({ state: 'launching' })]
    expect(runChip(withRuns(runs), runs, 'card-notes').state).toBe('launching')
  })
})

describe('retryOf', () => {
  it.each(STATES)(
    'offers retry on a %s run exactly when the worker would take it, or says why not',
    (state) => {
      for (const enabled of [true, false]) {
        const data = withRuns(
          [run({ id: 'run-1', state })],
          withRules(board(), 'col-review', [rule({ enabled })])
        )
        const offer = retryOf(data, data.runs[0] ?? run())
        const result = applyCommand(data, { type: 'run.retry', runId: 'run-1' }, testContext())
        if (state === 'failed' || state === 'unknown') {
          expect(offer).toEqual(result.ok ? {} : { off: result.error })
          expect(offer?.off).toBe(enabled ? undefined : 'The rule is off; turn it on to retry.')
        } else {
          expect(offer).toBeUndefined()
          expect(result.ok).toBe(false)
        }
      }
    }
  )

  it('is not offered on a run that was already retried, but is on the retry', () => {
    const runs = [
      run({ id: 'a', state: 'failed' }),
      run({ id: 'b', attempt: 1, state: 'unknown' }),
      run({ id: 'c', moveSeq: 2, attempt: 0, state: 'failed' })
    ]
    const data = withRuns(runs)
    expect(runs.map((entry) => retryOf(data, entry))).toEqual([undefined, {}, {}])
  })

  it('is not offered on a run only the preview has', () => {
    const preview = run({ id: 'preview-3', state: 'failed' })
    expect(retryOf(withRuns([preview]), preview)).toBeUndefined()
  })

  it('carries the worker’s reason when the queue is full', () => {
    const queued = Array.from({ length: 200 }, (_, n) =>
      run({ id: `q-${n}`, cardId: 'card-login', moveSeq: n, state: 'queued' })
    )
    const failed = run({ id: 'f', state: 'failed' })
    expect(retryOf(withRuns([...queued, failed]), failed)).toEqual({
      off: 'Too many queued runs; dismiss some or wait.'
    })
  })
})

describe('historyOf', () => {
  it('lists the card’s runs newest first, with what dismissing each does', () => {
    const runs = STATES.map((state, n) =>
      run({ id: `r-${n}`, moveSeq: n, state, columnId: n === 7 ? 'col-gone' : 'col-review' })
    )
    const rows = historyOf(
      withRuns([...runs, run({ id: 'x', cardId: 'card-login' })]),
      'card-notes'
    )
    expect(rows.map((row) => [row.run.state, row.column, row.dismiss])).toEqual([
      ['dismissed', 'A deleted column', undefined],
      ['unknown', 'Review', dismissHelp('finished')],
      ['failed', 'Review', dismissHelp('finished')],
      ['done', 'Review', dismissHelp('finished')],
      ['needs-you', 'Review', dismissHelp('in-flight')],
      ['running', 'Review', dismissHelp('in-flight')],
      ['launching', 'Review', dismissHelp('in-flight')],
      ['queued', 'Review', dismissHelp('queued')]
    ])
    expect(rows.map((row) => row.retry !== undefined)).toEqual([
      false,
      true,
      true,
      false,
      false,
      false,
      false,
      false
    ])
    expect(rows[0]?.rule).toBe('Review')
  })

  it('offers no dismiss on a run only the preview has', () => {
    expect(
      historyOf(withRuns([run({ id: 'preview-1' })]), 'card-notes')[0]?.dismiss
    ).toBeUndefined()
  })
})

describe('runNews', () => {
  it('says which runs started, need the person or ended, and nothing else', () => {
    const before = withRuns([
      run({ id: 'a', state: 'launching' }),
      run({ id: 'b', ruleId: 'rule-risks', state: 'running' }),
      run({ id: 'c', cardId: 'card-login', state: 'running' }),
      run({ id: 'd', cardId: 'card-login', ruleId: 'rule-risks', state: 'running' }),
      run({ id: 'e', cardId: 'card-guide', state: 'queued' })
    ])
    const after = withRuns([
      run({ id: 'a', state: 'running' }),
      run({ id: 'b', ruleId: 'rule-risks', state: 'needs-you' }),
      run({ id: 'c', cardId: 'card-login', state: 'dismissed' }),
      run({ id: 'd', cardId: 'card-login', ruleId: 'rule-risks', state: 'running' }),
      run({ id: 'e', cardId: 'card-guide', state: 'launching' }),
      run({ id: 'f', cardId: 'card-guide', state: 'done' })
    ])
    expect(runNews(before, after)).toBe(
      'Write the release notes: Review, Running. Write the release notes: Risks, Needs you.'
    )
    expect(runNews(after, after)).toBe('')
  })

  it.each<[RunState, string]>([
    ['done', 'Done'],
    ['failed', 'Failed'],
    ['unknown', 'No result']
  ])('tells when a run ends %s', (state, label) => {
    const before = withRuns([run({ state: 'running' })])
    const after = withRuns([run({ state })])
    expect(runNews(before, after)).toBe(`Write the release notes: Review, ${label}.`)
  })
})
