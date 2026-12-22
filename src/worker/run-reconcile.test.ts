import { describe, expect, it } from 'vitest'
import { run } from '../shared/test-data'
import type { Run, RunState } from '../shared/types'
import { createFakeHost } from '../../test/fake-host'
import { HostError } from './host-port'
import { createRunTracker, type HostSnapshot } from './run-tracker'
import { readSnapshot } from './snapshot'

const tracker = createRunTracker(() => 90_000)
const GONE = 'The terminal or workspace of this run no longer exists.'
const TIMEOUT = 1_000

// A run whose terminal Orca has named before, so its absence from the list counts.
const inExisting = (state: RunState = 'running'): Run =>
  run({ id: 'run-1', state, terminalId: 'term-1', workspaceId: 'ws-main', reported: true })
const inNew = (state: RunState = 'running'): Run =>
  run({ id: 'run-2', ruleId: 'rule-risks', state, workspaceId: 'ws-new-1' })

const snapshot = (
  workspaces: string[] | null,
  terminals: Record<string, string[]> = {}
): HostSnapshot => ({
  workspaceIds: workspaces && new Set(workspaces),
  terminalsByWorkspace: new Map(Object.entries(terminals).map(([id, list]) => [id, new Set(list)])),
  terminalStates: new Map()
})

describe('reconcile at startup', () => {
  it('a run that was launching becomes unknown, with a message that says to check and retry', () => {
    const [after] = tracker.reconcile([run({ state: 'launching' })], snapshot(null))
    expect(after).toMatchObject({ state: 'unknown', updatedAt: 90_000 })
    expect(after?.message).toContain('may or may not have started')
    expect(after?.message).toContain('Retry')
  })

  it('a run in a workspace that is no longer listed is unknown, whichever live state it was in', () => {
    const runs = [inExisting('needs-you'), inNew()]
    const after = tracker.reconcile(runs, snapshot(['ws-other']))
    expect(after.map((r) => [r.state, r.message])).toEqual([
      ['unknown', GONE],
      ['unknown', GONE]
    ])
  })

  it('a run whose terminal is no longer in its workspace is unknown; one whose terminal is there is left', () => {
    const gone = tracker.reconcile([inExisting()], snapshot(['ws-main'], { 'ws-main': ['term-7'] }))
    expect(gone[0]).toMatchObject({ state: 'unknown', message: GONE })
    const runs = [inExisting('needs-you')]
    expect(tracker.reconcile(runs, snapshot(['ws-main'], { 'ws-main': ['term-1'] }))).toBe(runs)
  })

  it('a run whose terminal Orca never named is left though the terminal is not listed, and marked once it is', () => {
    const fresh = [
      run({ id: 'run-1', state: 'running', terminalId: 'term-1', workspaceId: 'ws-main' })
    ]
    expect(tracker.reconcile(fresh, snapshot(['ws-main'], { 'ws-main': ['term-7'] }))).toBe(fresh)
    // Its workspace going still closes it.
    expect(tracker.reconcile(fresh, snapshot(['ws-other']))[0]).toMatchObject({ state: 'unknown' })
    const listed = {
      ...snapshot(['ws-main'], { 'ws-main': ['term-1'] }),
      terminalStates: new Map([['term-1', 'working']])
    }
    // Marked without a new time: the time shown is when its state last changed.
    expect(tracker.reconcile(fresh, listed)[0]).toEqual(inExisting())
  })

  it('a run in a new workspace that is still listed is left, with nothing to check its agent against', () => {
    const runs = [inNew()]
    expect(tracker.reconcile(runs, snapshot(['ws-new-1']))).toBe(runs)
  })

  it('leaves runs alone when Orca could not say what exists', () => {
    const runs = [inExisting(), inNew()]
    expect(tracker.reconcile(runs, snapshot(null))).toBe(runs)
    // Workspace known to exist, its terminals not read: nothing proves the terminal gone.
    expect(tracker.reconcile(runs, snapshot(['ws-main', 'ws-new-1']))).toBe(runs)
  })

  it('does not touch queued or finished runs', () => {
    const runs = [
      run({ state: 'queued' }),
      ...(['done', 'failed', 'unknown', 'dismissed'] as const).map((s) => inExisting(s))
    ]
    expect(tracker.reconcile(runs, snapshot([]))).toBe(runs)
  })
})

describe('readSnapshot', () => {
  it('asks Orca nothing when no run is live', async () => {
    const host = createFakeHost()
    const result = await readSnapshot(
      host.port,
      [run({ state: 'queued' }), inExisting('done')],
      TIMEOUT
    )
    expect(host.calls).toEqual([])
    expect(tracker.reconcile([inExisting('done')], result)[0]?.state).toBe('done')
  })

  it('lists workspaces once and the agents of the workspaces that hold a run with a terminal', async () => {
    const host = createFakeHost()
    host.setAgents('ws-main', [{ terminalId: 'term-1', agent: 'claude', state: 'working' }])
    const result = await readSnapshot(host.port, [inExisting(), inNew()], TIMEOUT)
    expect(host.calls.map((call) => call.method)).toEqual(['workspaceList', 'agentsList'])
    expect(host.callsOf('agentsList')[0]?.params).toEqual({ workspaceId: 'ws-main' })
    expect(result.workspaceIds).toEqual(new Set(['ws-main']))
    expect(result.terminalsByWorkspace.get('ws-main')).toEqual(new Set(['term-1']))
  })

  it('does not ask for the agents of a workspace the complete list lacks', async () => {
    const host = createFakeHost()
    const lost = run({
      id: 'run-4',
      state: 'running',
      terminalId: 'term-4',
      workspaceId: 'ws-lost'
    })
    const result = await readSnapshot(host.port, [lost], TIMEOUT)
    expect(host.calls.map((call) => call.method)).toEqual(['workspaceList'])
    expect(tracker.reconcile([lost], result)[0]).toMatchObject({ state: 'unknown', message: GONE })
  })

  it('shows what Orca does not list as gone, through reconcile', async () => {
    const host = createFakeHost()
    host.setAgents('ws-main', [{ terminalId: 'term-1', agent: 'claude', state: 'working' }])
    const result = await readSnapshot(host.port, [inExisting(), inNew()], TIMEOUT)
    const after = tracker.reconcile([inExisting(), inNew()], result)
    // The new workspace is not in Orca's list; the existing run's terminal still is.
    expect(after.map((r) => r.state)).toEqual(['running', 'unknown'])
  })

  it('does not count a truncated list as proof of anything', async () => {
    const host = createFakeHost()
    host.setTruncated(true)
    host.setAgents('ws-main', [])
    const result = await readSnapshot(host.port, [inExisting(), inNew()], TIMEOUT)
    expect(result.workspaceIds).toBeNull()
    const after = tracker.reconcile([inExisting(), inNew()], result)
    // Only the terminal that Orca did list as empty shows its run gone.
    expect(after.map((r) => r.state)).toEqual(['unknown', 'running'])
  })

  it('does not call a terminal gone when an agent of the workspace has no terminal listed', async () => {
    const host = createFakeHost()
    host.setAgents('ws-main', [{ terminalId: null, agent: 'claude', state: 'working' }])
    const runs = [inExisting()]
    const result = await readSnapshot(host.port, runs, TIMEOUT)
    expect(result.terminalsByWorkspace.has('ws-main')).toBe(false)
    expect(tracker.reconcile(runs, result)).toBe(runs)
  })

  it('leaves runs alone when the lists fail', async () => {
    const host = createFakeHost()
    host.failNext('workspaceList', new HostError('unavailable', 'not ready'))
    host.failNext('agentsList', new HostError('unavailable', 'not ready'))
    const runs = [inExisting(), inNew()]
    const result = await readSnapshot(host.port, runs, TIMEOUT)
    expect(tracker.reconcile(runs, result)).toBe(runs)
  })

  it('keeps what it could read when one workspace fails', async () => {
    const host = createFakeHost()
    host.setWorkspaces([
      { id: 'ws-main', name: 'main', projectId: null, hostId: null },
      { id: 'ws-b', name: 'b', projectId: null, hostId: null }
    ])
    host.setAgents('ws-b', [])
    host.failNext('agentsList', new HostError('timeout', 'slow'))
    const inB = run({
      id: 'run-3',
      state: 'running',
      terminalId: 'term-3',
      workspaceId: 'ws-b',
      reported: true
    })
    const runs = [inExisting(), inB]
    const result = await readSnapshot(host.port, runs, TIMEOUT)
    expect(result.terminalsByWorkspace.has('ws-main')).toBe(false)
    expect(tracker.reconcile(runs, result).map((r) => r.state)).toEqual(['running', 'unknown'])
  })
})

describe('reconcile and the state Orca lists for a terminal', () => {
  const listed = (state: string): HostSnapshot => ({
    workspaceIds: new Set(['ws-main']),
    terminalsByWorkspace: new Map([['ws-main', new Set(['term-1'])]]),
    terminalStates: new Map([['term-1', state]])
  })

  it('closes a run whose agent finished while nobody was listening, as unknown: how it ended is not known', () => {
    const [after] = tracker.reconcile([inExisting()], listed('done'))
    expect(after).toMatchObject({
      state: 'unknown',
      message: 'The agent finished, but Orca did not say whether it succeeded.'
    })
  })

  it('leaves a run alone when the agent is listed as done in the seconds after its launch', () => {
    const fresh = [{ ...inExisting(), createdAt: 90_000 - 3_000 }]
    expect(tracker.reconcile(fresh, listed('done'))).toBe(fresh)
  })

  it('turns a run into needs-you when its agent waits for the person, and back when it works again', () => {
    for (const state of ['blocked', 'waiting']) {
      expect(tracker.reconcile([inExisting('running')], listed(state))[0]?.state).toBe('needs-you')
    }
    expect(tracker.reconcile([inExisting('needs-you')], listed('working'))[0]?.state).toBe(
      'running'
    )
  })

  it('leaves a run whose listed state is the one it has, and returns the same list', () => {
    const runs = [inExisting('running')]
    expect(tracker.reconcile(runs, listed('working'))).toBe(runs)
  })

  it('reads the state of each terminal from the lists it asked for', async () => {
    const host = createFakeHost()
    host.setAgents('ws-main', [
      { terminalId: 'term-1', agent: 'claude', state: 'blocked' },
      { terminalId: 'term-9', agent: 'codex', state: 'done' }
    ])
    const result = await readSnapshot(host.port, [inExisting()], TIMEOUT)
    expect(result.terminalStates).toEqual(
      new Map([
        ['term-1', 'blocked'],
        ['term-9', 'done']
      ])
    )
  })
})
