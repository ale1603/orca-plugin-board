import { describe, expect, it } from 'vitest'
import { deriveCardState, isInFlight, isOpen, latestRuns, mapAgentStatus } from './run-state'
import { run } from './test-data'
import type { RunState } from './types'

describe('mapAgentStatus', () => {
  it.each([
    ['working', undefined, 'running'],
    ['working', 'success', 'running'],
    ['blocked', undefined, 'needs-you'],
    ['waiting', undefined, 'needs-you'],
    ['blocked', 'failure', 'needs-you'],
    ['done', 'success', 'done'],
    ['done', 'failure', 'failed'],
    ['done', 'cancellation', 'failed'],
    ['done', 'interruption', 'failed'],
    ['done', 'unconfirmed', 'failed'],
    ['done', 'superseded', 'failed'],
    ['done', undefined, 'failed'],
    ['done', null, 'failed'],
    ['done', 'Success', 'failed'],
    ['done', 'something-new', 'failed'],
    ['idle', undefined, 'running']
  ] as const)('maps state %s with outcome %s to %s', (state, outcome, expected) => {
    expect(mapAgentStatus({ state, outcome })).toBe(expected)
  })

  it('reads the outcome as optional', () => {
    expect(mapAgentStatus({ state: 'done' })).toBe('failed')
  })
})

describe('isInFlight and isOpen', () => {
  const states: RunState[] = [
    'queued',
    'launching',
    'running',
    'needs-you',
    'done',
    'failed',
    'unknown',
    'dismissed'
  ]

  it('holds the rule while launching, running or needing the person', () => {
    expect(states.filter((state) => isInFlight({ state }))).toEqual([
      'launching',
      'running',
      'needs-you'
    ])
  })

  it('counts queued runs as open too', () => {
    expect(states.filter((state) => isOpen({ state }))).toEqual([
      'queued',
      'launching',
      'running',
      'needs-you'
    ])
  })
})

describe('deriveCardState', () => {
  it('is none for a card without runs', () => {
    expect(deriveCardState([], 'card-notes')).toBe('none')
    expect(deriveCardState([run({ cardId: 'card-login', state: 'failed' })], 'card-notes')).toBe(
      'none'
    )
  })

  it('shows launching apart from running', () => {
    expect(deriveCardState([run({ state: 'launching' })], 'card-notes')).toBe('launching')
  })

  it('lets the latest run of each rule decide, so a retry replaces the failure it retried', () => {
    const runs = [run({ id: 'a', state: 'failed' }), run({ id: 'b', attempt: 1, state: 'done' })]
    expect(deriveCardState(runs, 'card-notes')).toBe('done')
  })

  it('shows the state that needs the most attention across rules', () => {
    const base = { cardId: 'card-notes' }
    const of = (...states: RunState[]) =>
      states.map((state, index) =>
        run({ ...base, id: `r${index}`, ruleId: `rule-${index}`, state })
      )
    expect(deriveCardState(of('done', 'failed', 'queued'), 'card-notes')).toBe('queued')
    expect(deriveCardState(of('done', 'failed', 'running'), 'card-notes')).toBe('running')
    expect(deriveCardState(of('running', 'needs-you'), 'card-notes')).toBe('needs-you')
    expect(deriveCardState(of('launching', 'running'), 'card-notes')).toBe('running')
    expect(deriveCardState(of('queued', 'launching'), 'card-notes')).toBe('launching')
    expect(deriveCardState(of('done', 'failed'), 'card-notes')).toBe('failed')
    expect(deriveCardState(of('done', 'unknown'), 'card-notes')).toBe('unknown')
    expect(deriveCardState(of('done', 'done'), 'card-notes')).toBe('done')
  })

  it('hides a rule whose latest run was dismissed, even if an earlier one failed', () => {
    const runs = [
      run({ id: 'a', state: 'failed' }),
      run({ id: 'b', attempt: 1, state: 'dismissed' })
    ]
    expect(deriveCardState(runs, 'card-notes')).toBe('none')
  })
})

describe('latestRuns', () => {
  it("keeps the newest run of each rule of the card, dismissed ones too, and no other card's", () => {
    const runs = [
      run({ id: 'a', ruleId: 'rule-1', state: 'failed' }),
      run({ id: 'b', ruleId: 'rule-2', state: 'done' }),
      run({ id: 'c', cardId: 'card-login', ruleId: 'rule-1', state: 'running' }),
      run({ id: 'd', ruleId: 'rule-1', attempt: 1, state: 'dismissed' })
    ]
    expect(latestRuns(runs, 'card-notes').map((entry) => entry.id)).toEqual(['d', 'b'])
  })
})
