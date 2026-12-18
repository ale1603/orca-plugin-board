import { describe, expect, it } from 'vitest'
import { run } from '../shared/test-data'
import type { Run } from '../shared/types'
import { statusEvent } from '../../test/fake-host'
import { createRunTracker } from './run-tracker'

const launching = run({ id: 'run-1', state: 'launching' })
// The run as `launchRun` records it once Orca has answered.
const running = (extra: Partial<Run>): Run => run({ id: 'run-1', state: 'running', ...extra })
const existing = () => running({ terminalId: 'term-1', workspaceId: 'ws-main' })

function setup() {
  const clock = { now: 1_000 }
  return { clock, tracker: createRunTracker(() => clock.now) }
}

describe('events that arrive before the launch result is recorded', () => {
  it('are held and applied once the run has its terminal', () => {
    const { tracker } = setup()
    const early = statusEvent({ state: 'blocked', receivedAt: 10, terminalId: 'term-1' })
    const before = [launching]
    expect(tracker.onAgentStatus(before, early)).toBe(before)
    expect(tracker.flush([existing()])[0]?.state).toBe('needs-you')
  })

  it('are matched by workspace for a run in a new workspace', () => {
    const { tracker } = setup()
    tracker.onAgentStatus(
      [launching],
      statusEvent({ state: 'blocked', receivedAt: 10, workspaceListId: 'ws-new-1' })
    )
    expect(tracker.flush([running({ workspaceId: 'ws-new-1' })])[0]?.state).toBe('needs-you')
  })

  it('keep their order: working, then done, ends done', () => {
    const { tracker } = setup()
    tracker.onAgentStatus(
      [launching],
      statusEvent({ state: 'working', receivedAt: 10, terminalId: 'term-1' })
    )
    tracker.onAgentStatus(
      [launching],
      statusEvent({ state: 'done', outcome: 'success', receivedAt: 20, terminalId: 'term-1' })
    )
    expect(tracker.flush([existing()])[0]?.state).toBe('done')
  })

  it('give way to a newer event that was applied directly meanwhile', () => {
    const { tracker } = setup()
    tracker.onAgentStatus(
      [launching],
      statusEvent({ state: 'working', receivedAt: 5, terminalId: 'term-1' })
    )
    const live = tracker.onAgentStatus(
      [existing()],
      statusEvent({ state: 'blocked', receivedAt: 10, terminalId: 'term-1' })
    )
    expect(tracker.flush(live)[0]?.state).toBe('needs-you')
  })

  it('are applied once: a later flush finds nothing left', () => {
    const { tracker } = setup()
    tracker.onAgentStatus(
      [launching],
      statusEvent({ state: 'blocked', receivedAt: 10, terminalId: 'term-1' })
    )
    tracker.flush([existing()])
    const resumed = [existing()]
    expect(tracker.flush(resumed)).toBe(resumed)
  })

  it('stay held for another run until their own turn comes', () => {
    const { tracker } = setup()
    tracker.onAgentStatus(
      [launching],
      statusEvent({ state: 'blocked', receivedAt: 10, terminalId: 'term-2' })
    )
    expect(tracker.flush([existing()])[0]?.state).toBe('running')
    const second = running({ id: 'run-1', terminalId: 'term-2', workspaceId: 'ws-main' })
    expect(tracker.flush([second])[0]?.state).toBe('needs-you')
  })
})

describe('what is not held', () => {
  it('an event that matches nothing while no launch is in flight', () => {
    const { tracker } = setup()
    const idle = [run({ state: 'queued' }), run({ id: 'run-9', state: 'done' })]
    tracker.onAgentStatus(
      idle,
      statusEvent({ state: 'blocked', receivedAt: 10, terminalId: 'term-1' })
    )
    expect(tracker.flush([existing()])[0]?.state).toBe('running')
  })

  it('an event that has waited the whole 60 s', () => {
    const { tracker, clock } = setup()
    tracker.onAgentStatus(
      [launching],
      statusEvent({ state: 'blocked', receivedAt: 10, terminalId: 'term-1' })
    )
    clock.now += 60_000
    expect(tracker.flush([existing()])[0]?.state).toBe('running')
  })

  it('an event just inside those 60 s is still applied', () => {
    const { tracker, clock } = setup()
    tracker.onAgentStatus(
      [launching],
      statusEvent({ state: 'blocked', receivedAt: 10, terminalId: 'term-1' })
    )
    clock.now += 59_999
    expect(tracker.flush([existing()])[0]?.state).toBe('needs-you')
  })

  it('the oldest events once 50 are held', () => {
    const { tracker } = setup()
    for (let n = 1; n <= 51; n += 1) {
      tracker.onAgentStatus(
        [launching],
        statusEvent({ state: 'blocked', receivedAt: n, terminalId: `other-${n}` })
      )
    }
    const evicted = running({ terminalId: 'other-1', workspaceId: 'ws-main' })
    const kept = running({ terminalId: 'other-2', workspaceId: 'ws-main' })
    expect(tracker.flush([evicted])[0]?.state).toBe('running')
    expect(tracker.flush([kept])[0]?.state).toBe('needs-you')
  })
})
