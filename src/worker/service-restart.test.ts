import { describe, expect, it } from 'vitest'
import { board, run } from '../shared/test-data'
import { createFakeHost, statusEvent } from '../../test/fake-host'
import { FakeStorage } from '../../test/fake-storage'
import { createServiceHarness, moveToReview, singleRuleBoard } from '../../test/service-harness'
import { HostError } from './host-port'
import { unverifiedRuns } from './notices'

const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

// A first session starts the agents of a card moved into Review, then ends. The second service
// reads the same storage over a host of its own: Orca after a restart. With `reported`, Orca named
// the existing-workspace run's terminal before the end.
async function firstSession(data = board(), reported = false) {
  const storage = new FakeStorage()
  const before = createServiceHarness({ data, storage })
  await before.send(moveToReview('card-notes'))
  await before.service.idle()
  if (reported) {
    await before.service.onAgentStatus(
      statusEvent({ state: 'working', receivedAt: 10, terminalId: 'term-1' })
    )
  }
  return storage
}

describe('after a restart', () => {
  it('keeps following a run whose terminal and workspace are still there', async () => {
    const storage = await firstSession()
    const host = createFakeHost()
    host.setWorkspaces([
      { id: 'ws-main', name: 'main', projectId: 'proj-app', hostId: 'local' },
      { id: 'ws-new-2', name: 'review', projectId: 'proj-app', hostId: 'local' }
    ])
    host.setAgents('ws-main', [{ terminalId: 'term-1', agent: 'claude', state: 'working' }])
    const h = createServiceHarness({ storage, host })

    expect((await h.runs()).map((entry) => entry.state)).toEqual(['running', 'running'])
    expect(host.calls.map((call) => call.method)).toEqual(['workspaceList', 'agentsList'])

    await h.service.onAgentStatus(
      statusEvent({ state: 'done', outcome: 'success', receivedAt: 50, terminalId: 'term-1' })
    )
    expect((await h.runs()).map((entry) => entry.state)).toEqual(['done', 'running'])
  })

  it('closes a run whose terminal or workspace is gone as unknown, and starts nothing', async () => {
    const storage = await firstSession(board(), true)
    const host = createFakeHost()
    host.setAgents('ws-main', [])
    const h = createServiceHarness({ storage, host })

    const runs = await h.runs()
    expect(runs.map((entry) => entry.state)).toEqual(['unknown', 'unknown'])
    expect(runs.every((entry) => entry.message?.includes('no longer exists'))).toBe(true)
    await h.service.idle()
    expect(host.callsOf('agentLaunch')).toEqual([])
    expect(host.callsOf('workspaceCreate')).toEqual([])
    // The change was stored, and the panel is told about it.
    expect(h.pushed).toEqual([(await h.data()).revision])
    expect(storage.values.get('board')).toMatchObject({ runs: [{ state: 'unknown' }, {}] })
  })

  it('does not start again a launch that was cut off, and only then goes on with the queue', async () => {
    const storage = new FakeStorage()
    const before = createServiceHarness({ data: singleRuleBoard(), storage })
    before.host.crashNext('agentLaunch')
    await before.send(moveToReview('card-notes'))
    await before.send(moveToReview('card-login'))
    await tick() // the call went out and its answer never comes back
    expect((await before.runs()).map((entry) => entry.state)).toEqual(['launching', 'queued'])

    const h = createServiceHarness({ storage })
    await h.service.start()
    await h.service.idle()
    const [cut, next] = await h.runs()
    expect(cut).toMatchObject({ cardId: 'card-notes', state: 'unknown' })
    expect(cut?.message).toContain('Retry')
    // Its rule is free again, so the run behind it starts, once, and only that one.
    expect(next).toMatchObject({ cardId: 'card-login', state: 'running' })
    expect(h.host.callsOf('agentLaunch')).toHaveLength(1)
    expect(JSON.stringify(h.host.callsOf('agentLaunch')[0]?.params)).toContain('flaky login')
  })

  it('leaves the runs alone, and says so, when Orca cannot list its workspaces', async () => {
    const host = createFakeHost()
    host.failNext('workspaceList', new HostError('unavailable', 'Orca is not ready'))
    host.failNext('agentsList', new HostError('unavailable', 'Orca is not ready'))
    const data = board({
      runs: [
        run({ id: 'run-1', state: 'running', terminalId: 'term-1', workspaceId: 'ws-main' }),
        run({ id: 'run-2', ruleId: 'rule-risks', state: 'needs-you', workspaceId: 'ws-new-1' })
      ]
    })
    const h = createServiceHarness({ data, host })

    const loaded = await h.service.load()
    expect(loaded.data.runs).toMatchObject([{ state: 'running' }, { state: 'needs-you' }])
    expect(loaded.notices).toContain(unverifiedRuns())
    expect(loaded.readOnly).toBe(false)
    expect(h.pushed).toEqual([])
    expect((await h.send({ type: 'card.rename', cardId: 'card-notes', title: 'Notes' })).ok).toBe(
      true
    )
  })

  it('answers under a new epoch, so a revision that went down is not taken for an old one', async () => {
    const storage = await firstSession()
    const before = createServiceHarness({ storage })
    const old = await before.service.load()
    expect((await before.send({ type: 'column.add', name: 'Blocked' })).epoch).toBe(old.epoch)

    // The board is damaged meanwhile: the next worker starts a fresh one, at a lower revision.
    storage.seed('board', { version: 1, columns: 'oops' })
    const after = await createServiceHarness({ storage }).service.load()
    expect(after.data.revision).toBeLessThan(old.data.revision)
    expect(after.epoch).not.toBe(old.epoch)
  })

  it('stores the board without the queued runs it dropped, so the next worker does not say it again', async () => {
    const storage = new FakeStorage()
    storage.seed('board', board({ runs: [run({ id: 'run-gone', cardId: 'card-gone' })] }))
    const first = await createServiceHarness({ storage }).service.load()
    expect(first.notices).toEqual([expect.stringContaining('dropped')])
    expect(storage.values.get('board')).toMatchObject({ runs: [] })

    // The worker stopped while idle; the next one reads the cleaned board.
    expect((await createServiceHarness({ storage }).service.load()).notices).toEqual([])
  })

  it('leaves out a notice the person dismissed, and only that one', async () => {
    const host = createFakeHost()
    host.failNext('workspaceList', new HostError('unavailable', 'Orca is not ready'))
    const queuedForNothing = run({ id: 'run-gone', cardId: 'card-gone', state: 'queued' })
    const live = run({
      id: 'run-1',
      state: 'running',
      terminalId: 'term-1',
      workspaceId: 'ws-main'
    })
    const h = createServiceHarness({ data: board({ runs: [queuedForNothing, live] }), host })
    const { notices } = await h.service.load()
    expect(notices).toEqual([expect.stringContaining('dropped'), unverifiedRuns()])

    await h.service.dismissNotice('A notice nobody was shown.')
    expect((await h.service.load()).notices).toEqual(notices)
    await h.service.dismissNotice(unverifiedRuns())
    expect((await h.service.load()).notices).toEqual([notices[0]])
  })

  it('removes the text of cards that no longer exist, once, at the start', async () => {
    const storage = new FakeStorage()
    storage.seed('board', board()).seed('desc:card-notes', { text: 'Kept', seq: 1 })
    storage.seed('desc:card-gone', { text: 'Orphan', seq: 1 })
    const h = createServiceHarness({ storage })
    await h.service.start()
    expect(storage.values.has('desc:card-gone')).toBe(false)
    expect(storage.values.has('desc:card-notes')).toBe(true)
  })
})
