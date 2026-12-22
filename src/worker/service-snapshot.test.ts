import { describe, expect, it, vi } from 'vitest'
import { board, run } from '../shared/test-data'
import type { Run } from '../shared/types'
import { createFakeHost, statusEvent } from '../../test/fake-host'
import { createServiceHarness, moveToReview } from '../../test/service-harness'
import { unverifiedRuns } from './notices'

const GONE = 'The terminal or workspace of this run no longer exists.'

const inMain = (overrides: Partial<Run> = {}) =>
  run({ id: 'run-1', state: 'running', terminalId: 'term-1', workspaceId: 'ws-main', ...overrides })

// A host that lists the run's terminal, so that nothing is closed at startup.
function hostWithTerminal() {
  const host = createFakeHost()
  host.setAgents('ws-main', [{ terminalId: 'term-1', agent: 'claude', state: 'working' }])
  return host
}

describe('live runs are checked again when the panel loads', () => {
  it('and one whose terminal closed in the meantime is closed as unknown', async () => {
    const host = hostWithTerminal()
    const h = createServiceHarness({ data: board({ runs: [inMain()] }), host })
    expect((await h.runs())[0]?.state).toBe('running')

    host.setAgents('ws-main', [])
    h.advance(31_000)
    await h.service.load()
    await h.service.idle()
    expect((await h.runs())[0]).toMatchObject({ state: 'unknown', message: GONE })
    expect(h.pushed.at(-1)).toBe((await h.data()).revision)
  })

  it('at most every 30 seconds, and not at all while the startup check is that recent', async () => {
    const host = hostWithTerminal()
    const h = createServiceHarness({ data: board({ runs: [inMain()] }), host })
    await h.service.load()
    const asked = host.calls.length

    h.advance(10_000)
    await h.service.load()
    await h.service.idle()
    expect(host.calls).toHaveLength(asked)

    h.advance(21_000)
    await h.service.load()
    await h.service.idle()
    expect(host.calls.length).toBeGreaterThan(asked)
    const second = host.calls.length
    await h.service.load()
    await h.service.idle()
    expect(host.calls).toHaveLength(second)
  })

  it('asks Orca nothing when no run is live', async () => {
    const host = createFakeHost()
    const h = createServiceHarness({ data: board({ runs: [inMain({ state: 'done' })] }), host })
    h.advance(60_000)
    await h.service.load()
    await h.service.idle()
    expect(host.calls).toEqual([])
  })

  it('does not hold up the load, a command or an event while Orca is slow to answer', async () => {
    const host = hostWithTerminal()
    const h = createServiceHarness({ data: board({ runs: [inMain()] }), host })
    await h.service.load()
    host.setAgents('ws-main', [])
    const slow = host.holdNext('workspaceList')
    h.advance(31_000)

    expect((await h.service.load()).data.runs).toHaveLength(1)
    expect((await h.send({ type: 'card.rename', cardId: 'card-notes', title: 'Notes' })).ok).toBe(
      true
    )
    slow.release()
    await h.service.idle()
    expect((await h.runs())[0]?.state).toBe('unknown')
  })

  it('leaves alone a run that ended while Orca was answering', async () => {
    const host = hostWithTerminal()
    const h = createServiceHarness({ data: board({ runs: [inMain()] }), host })
    await h.service.load()
    host.setAgents('ws-main', [])
    const slow = host.holdNext('workspaceList')
    h.advance(31_000)
    await h.service.load()

    await h.service.onAgentStatus(
      statusEvent({ state: 'done', outcome: 'success', receivedAt: 5, terminalId: 'term-1' })
    )
    slow.release()
    await h.service.idle()
    expect((await h.runs())[0]?.state).toBe('done')
  })

  it('leaves alone a run that was not live when the check began', async () => {
    const host = hostWithTerminal()
    // The live run belongs to the second rule, so a move into Review can start the first one.
    const data = board({ runs: [inMain({ ruleId: 'rule-risks' })] })
    const h = createServiceHarness({ data, host })
    await h.service.load()
    host.setAgents('ws-main', [])
    const slow = host.holdNext('workspaceList')
    h.advance(31_000)
    await h.service.load()

    // A run starts while Orca is still answering; the answer cannot know its terminal.
    await h.send(moveToReview('card-notes'))
    await vi.waitFor(async () => {
      expect(await h.runOf('card-notes', 'rule-review')).toMatchObject({ state: 'running' })
    })
    slow.release()
    await h.service.idle()
    expect((await h.runs())[0]?.state).toBe('unknown')
    expect(await h.runOf('card-notes', 'rule-review')).toMatchObject({
      state: 'running',
      terminalId: 'term-1'
    })
  })

  it('leaves the runs alone when Orca does not answer in time, and the board goes on', async () => {
    const host = hostWithTerminal()
    const h = createServiceHarness({
      data: board({ runs: [inMain()] }),
      host,
      snapshotMs: 20
    })
    await h.service.load()
    host.setAgents('ws-main', [])
    host.holdNext('workspaceList') // never released
    h.advance(31_000)
    await h.service.load()
    await h.service.idle()
    expect((await h.runs())[0]?.state).toBe('running')
    expect((await h.send({ type: 'card.rename', cardId: 'card-notes', title: 'Notes' })).ok).toBe(
      true
    )
  })
})

describe('at startup, when Orca does not answer in time', () => {
  it('turns a launch cut off by a crash into unknown all the same, and says the rest was not checked', async () => {
    const host = hostWithTerminal()
    host.holdNext('workspaceList') // never released
    const data = board({
      runs: [inMain(), run({ id: 'run-2', ruleId: 'rule-risks', state: 'launching', attempt: 1 })]
    })
    const h = createServiceHarness({ data, host, snapshotMs: 20 })

    const loaded = await h.service.load()
    expect(loaded.data.runs.map((entry) => entry.state)).toEqual(['running', 'unknown'])
    expect(loaded.notices).toContain(unverifiedRuns())
    expect(loaded.readOnly).toBe(false)
    expect((await h.send({ type: 'card.rename', cardId: 'card-notes', title: 'Notes' })).ok).toBe(
      true
    )
  })

  it('gives up on the whole check, not on each call, and stops the calls that are under way', async () => {
    const host = hostWithTerminal()
    host.setWorkspaces([
      { id: 'ws-main', name: 'main', projectId: null, hostId: null },
      { id: 'ws-b', name: 'b', projectId: null, hostId: null },
      { id: 'ws-c', name: 'c', projectId: null, hostId: null }
    ])
    const signals: (AbortSignal | undefined)[] = []
    const slowBy = 15
    const data = board({
      runs: ['ws-main', 'ws-b', 'ws-c'].map((workspaceId, index) =>
        inMain({ id: `run-${index}`, workspaceId, terminalId: `term-${index}`, attempt: index })
      )
    })
    const h = createServiceHarness({
      data,
      host,
      snapshotMs: 40,
      through: (port) => ({
        ...port,
        workspaceList: async (options) => {
          signals.push(options?.signal)
          await new Promise((resolve) => setTimeout(resolve, slowBy))
          return port.workspaceList(options)
        },
        agentsList: async (params, options) => {
          signals.push(options?.signal)
          await new Promise((resolve) => setTimeout(resolve, slowBy))
          return port.agentsList(params, options)
        }
      })
    })
    const loaded = await h.service.load()
    // Four calls of 15 ms each would take 60 ms: past the 40 ms for all of them.
    expect(loaded.data.runs.every((entry) => entry.state === 'running')).toBe(true)
    expect(loaded.notices).toContain(unverifiedRuns())
    expect(signals.length).toBeGreaterThan(0)
    expect(signals.every((signal) => signal?.aborted === true)).toBe(true)
    // The fourth call is never made: the check was over before its turn.
    await new Promise((resolve) => setTimeout(resolve, 80))
    expect(signals.length).toBeLessThan(4)
  })
})
