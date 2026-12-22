import { describe, expect, it } from 'vitest'
import { run } from '../shared/test-data'
import type { Run, RunState } from '../shared/types'
import { createFakeHost, statusEvent } from '../../test/fake-host'
import { createRunTracker } from './run-tracker'

// A clock that moves on every read, so an untouched run is told apart from a rewritten one.
function tracker() {
  let time = 1_000_000
  return createRunTracker(() => (time += 10))
}

const inExisting = (state: RunState = 'running', extra: Partial<Run> = {}) =>
  run({ id: 'run-1', state, terminalId: 'term-1', workspaceId: 'ws-main', ...extra })
const inNew = (state: RunState = 'running', extra: Partial<Run> = {}) =>
  run({ id: 'run-2', ruleId: 'rule-risks', state, workspaceId: 'ws-new-1', ...extra })

const FINISHED: RunState[] = ['done', 'failed', 'unknown', 'dismissed']

describe('an agent that works, waits for the person and finishes', () => {
  it('follows blocked or waiting, back to working, then done', () => {
    const t = tracker()
    let runs = [inExisting()]
    runs = t.onAgentStatus(
      runs,
      statusEvent({ state: 'blocked', receivedAt: 10, terminalId: 'term-1' })
    )
    expect(runs[0]?.state).toBe('needs-you')
    runs = t.onAgentStatus(
      runs,
      statusEvent({ state: 'working', receivedAt: 20, terminalId: 'term-1' })
    )
    expect(runs[0]?.state).toBe('running')
    runs = t.onAgentStatus(
      runs,
      statusEvent({ state: 'waiting', receivedAt: 30, terminalId: 'term-1' })
    )
    expect(runs[0]?.state).toBe('needs-you')
    runs = t.onAgentStatus(
      runs,
      statusEvent({ state: 'done', outcome: 'success', receivedAt: 40, terminalId: 'term-1' })
    )
    expect(runs[0]).toMatchObject({ state: 'done' })
    expect(runs[0]?.message).toBeUndefined()
  })

  it.each(['failure', 'cancellation', 'superseded', 'interruption', 'unconfirmed'] as const)(
    'done with outcome %s is failed, with the outcome in the message',
    (outcome) => {
      const [after] = tracker().onAgentStatus(
        [inExisting()],
        statusEvent({ state: 'done', outcome, receivedAt: 10, terminalId: 'term-1' })
      )
      expect(after).toMatchObject({
        state: 'failed',
        message: `The agent ended with outcome "${outcome}".`
      })
    }
  )

  it('done with no outcome at all is unknown: Orca never implies success', () => {
    for (const mainAgent of [true, false]) {
      const [after] = tracker().onAgentStatus(
        [inExisting()],
        statusEvent({ state: 'done', receivedAt: 10, terminalId: 'term-1', mainAgent })
      )
      expect(after).toMatchObject({ state: 'unknown' })
      expect(after?.message).toContain('did not say whether it succeeded')
    }
  })

  it('ignores a done with no outcome in the first seconds: the agent is idle at its prompt', () => {
    const t = tracker()
    const fresh = inExisting('running', { createdAt: 1_000_000 - 3_000 })
    let runs = t.onAgentStatus(
      [fresh],
      statusEvent({ state: 'done', receivedAt: 10, terminalId: 'term-1' })
    )
    expect(runs[0]).toMatchObject({ state: 'running' })
    runs = t.onAgentStatus(
      runs,
      statusEvent({ state: 'working', receivedAt: 20, terminalId: 'term-1' })
    )
    expect(runs[0]).toMatchObject({ state: 'running' })
    runs = t.onAgentStatus(
      runs,
      statusEvent({ state: 'done', outcome: 'success', receivedAt: 30, terminalId: 'term-1' })
    )
    expect(runs[0]).toMatchObject({ state: 'done' })
  })

  it('still ends at once a run that finishes with an outcome in the first seconds', () => {
    const [after] = tracker().onAgentStatus(
      [inExisting('running', { createdAt: 1_000_000 - 3_000 })],
      statusEvent({ state: 'done', outcome: 'success', receivedAt: 10, terminalId: 'term-1' })
    )
    expect(after).toMatchObject({ state: 'done' })
  })

  it('a finished main agent ends the run although a sub-agent still works', () => {
    const settledButChildrenWork = {
      ...statusEvent({ state: 'done', outcome: 'success', receivedAt: 10, terminalId: 'term-1' }),
      state: 'working' as const
    }
    const [after] = tracker().onAgentStatus([inExisting()], settledButChildrenWork)
    expect(after).toMatchObject({ state: 'done' })
    expect(after?.message).toBeUndefined()
  })

  it('the main agent working keeps the run going although a sub-agent waits for the person', () => {
    const childBlocked = {
      ...statusEvent({ state: 'working', receivedAt: 10, terminalId: 'term-1' }),
      state: 'blocked' as const
    }
    const runs = [inExisting('running', { reported: true })]
    expect(tracker().onAgentStatus(runs, childBlocked)).toBe(runs)
  })

  it('marks the run once Orca names its terminal, even by a late event, keeping its time', () => {
    const t = tracker()
    const [marked] = t.onAgentStatus(
      [inExisting()],
      statusEvent({ state: 'working', receivedAt: 10, terminalId: 'term-1' })
    )
    expect(marked).toEqual(inExisting('running', { reported: true }))
    const late = t.onAgentStatus(
      [inExisting('needs-you')],
      statusEvent({ state: 'working', receivedAt: 5, terminalId: 'term-1' })
    )
    expect(late[0]).toEqual(inExisting('needs-you', { reported: true }))
    // A run in a new workspace has no terminal to mark.
    const ofNew = [inNew()]
    const event = statusEvent({ state: 'working', receivedAt: 20, workspaceListId: 'ws-new-1' })
    expect(t.onAgentStatus(ofNew, event)).toBe(ofNew)
  })

  it('the main agent waiting for the person is needs-you whatever the top level says', () => {
    const event = {
      ...statusEvent({ state: 'blocked', receivedAt: 10, terminalId: 'term-1' }),
      state: 'working' as const
    }
    expect(tracker().onAgentStatus([inExisting()], event)[0]?.state).toBe('needs-you')
  })

  it('takes the failure verdict from the main agent too', () => {
    const event = {
      ...statusEvent({ state: 'done', outcome: 'failure', receivedAt: 10, terminalId: 'term-1' }),
      state: 'working' as const
    }
    expect(tracker().onAgentStatus([inExisting()], event)[0]).toMatchObject({
      state: 'failed',
      message: 'The agent ended with outcome "failure".'
    })
  })

  it('takes a state from the top level when the host sends no main agent', () => {
    const [after] = tracker().onAgentStatus(
      [inExisting()],
      statusEvent({ state: 'blocked', receivedAt: 10, terminalId: 'term-1', mainAgent: false })
    )
    expect(after?.state).toBe('needs-you')
  })

  it('clears the message of a run that goes on working', () => {
    const [after] = tracker().onAgentStatus(
      [inExisting('needs-you', { message: 'old' })],
      statusEvent({ state: 'working', receivedAt: 10, terminalId: 'term-1' })
    )
    expect(after).toMatchObject({ state: 'running' })
    expect(after).not.toHaveProperty('message')
  })
})

describe('which run an event belongs to', () => {
  it('a run with a terminal takes only that terminal, whatever the workspace says', () => {
    const runs = [inExisting()]
    const other = statusEvent({
      state: 'done',
      outcome: 'success',
      receivedAt: 10,
      terminalId: 'term-9',
      workspaceListId: 'ws-main'
    })
    expect(tracker().onAgentStatus(runs, other)).toBe(runs)
    const noTerminal = statusEvent({
      state: 'done',
      outcome: 'success',
      receivedAt: 10,
      workspaceListId: 'ws-main'
    })
    expect(tracker().onAgentStatus(runs, noTerminal)).toBe(runs)
  })

  it('a run in its own workspace takes the events of that workspace by its listed id', () => {
    const runs = [inNew()]
    const event = statusEvent({
      state: 'blocked',
      receivedAt: 10,
      workspaceListId: 'ws-new-1',
      workspaceId: 'raw-1'
    })
    expect(tracker().onAgentStatus(runs, event)[0]?.state).toBe('needs-you')
  })

  it('also by the raw id, and not when the event names no workspace or another one', () => {
    const runs = [inNew()]
    const raw = statusEvent({ state: 'blocked', receivedAt: 10, workspaceId: 'ws-new-1' })
    expect(tracker().onAgentStatus(runs, raw)[0]?.state).toBe('needs-you')
    expect(
      tracker().onAgentStatus(
        runs,
        statusEvent({ state: 'blocked', receivedAt: 10, workspaceId: null })
      )
    ).toBe(runs)
    const elsewhere = statusEvent({
      state: 'blocked',
      receivedAt: 10,
      workspaceListId: 'ws-main',
      workspaceId: 'raw-2'
    })
    expect(tracker().onAgentStatus(runs, elsewhere)).toBe(runs)
  })

  it('moves only the runs it belongs to', () => {
    const runs = [inExisting(), inNew()]
    const after = tracker().onAgentStatus(
      runs,
      statusEvent({ state: 'blocked', receivedAt: 10, terminalId: 'term-1' })
    )
    expect(after.map((r) => r.state)).toEqual(['needs-you', 'running'])
    expect(after[1]).toBe(runs[1])
  })

  it('reaches the tracker through the host event hook', () => {
    const host = createFakeHost()
    const t = tracker()
    let runs = [inExisting()]
    host.events.on('agent.status.changed', (event) => {
      runs = t.onAgentStatus(runs, event)
    })
    host.emitStatus(statusEvent({ state: 'blocked', receivedAt: 10, terminalId: 'term-1' }))
    expect(runs[0]?.state).toBe('needs-you')
  })
})

describe('duplicates, late events and runs that ended', () => {
  it('a repeated event changes nothing, not even the update time', () => {
    const t = tracker()
    const event = statusEvent({ state: 'blocked', receivedAt: 10, terminalId: 'term-1' })
    const once = t.onAgentStatus([inExisting()], event)
    expect(t.onAgentStatus(once, event)).toBe(once)
  })

  it('an older event arriving after a newer one is ignored', () => {
    const t = tracker()
    let runs = t.onAgentStatus(
      [inExisting()],
      statusEvent({ state: 'blocked', receivedAt: 20, terminalId: 'term-1' })
    )
    const late = statusEvent({ state: 'working', receivedAt: 10, terminalId: 'term-1' })
    expect(t.onAgentStatus(runs, late)).toBe(runs)
    runs = t.onAgentStatus(
      runs,
      statusEvent({ state: 'working', receivedAt: 30, terminalId: 'term-1' })
    )
    expect(runs[0]?.state).toBe('running')
  })

  it.each(FINISHED)('a %s run is not moved by any later event', (state) => {
    const runs = [inExisting(state, { message: 'kept' }), inNew(state)]
    const t = tracker()
    for (const s of ['working', 'blocked', 'waiting', 'done'] as const) {
      const event = statusEvent({
        state: s,
        outcome: 'success',
        receivedAt: 50,
        terminalId: 'term-1',
        workspaceListId: 'ws-new-1'
      })
      expect(t.onAgentStatus(runs, event)).toBe(runs)
    }
  })

  it('a queued run is not moved by events', () => {
    const runs = [run({ terminalId: 'term-1' })]
    const event = statusEvent({
      state: 'done',
      outcome: 'success',
      receivedAt: 10,
      terminalId: 'term-1'
    })
    expect(tracker().onAgentStatus(runs, event)).toBe(runs)
  })
})

describe('a workspace that is removed', () => {
  const removed = (id: string, listId?: string) => ({
    workspaceId: id,
    ...(listId === undefined ? {} : { workspaceListId: listId }),
    kind: 'worktree' as const,
    path: '/tmp/x'
  })

  it('ends the live runs in it as unknown, by listed id or raw id', () => {
    const t = tracker()
    const runs = [
      inExisting(),
      inNew('needs-you'),
      inNew('running', { id: 'run-3', workspaceId: 'ws-other' })
    ]
    const after = t.onWorkspaceRemoved(runs, removed('raw-1', 'ws-new-1'))
    expect(after[1]).toMatchObject({ state: 'unknown', message: 'The workspace was removed.' })
    expect(after[0]).toBe(runs[0])
    expect(after[2]).toBe(runs[2])
    expect(t.onWorkspaceRemoved(runs, removed('ws-main'))[0]?.state).toBe('unknown')
  })

  it('leaves finished, dismissed and queued runs alone', () => {
    const runs = [
      ...FINISHED.map((s, i) => inNew(s, { id: `r${i}` })),
      inNew('queued', { id: 'q' })
    ]
    expect(tracker().onWorkspaceRemoved(runs, removed('x', 'ws-new-1'))).toBe(runs)
  })
})
