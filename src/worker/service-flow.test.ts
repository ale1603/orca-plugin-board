import { describe, expect, it, vi } from 'vitest'
import { LIMITS } from '../shared/limits'
import { board, run } from '../shared/test-data'
import { statusEvent } from '../../test/fake-host'
import {
  createServiceHarness,
  moveToReview,
  singleRuleBoard,
  page
} from '../../test/service-harness'
import { createFakeHost } from '../../test/fake-host'
import { HostError } from './host-port'
import { stopping as stoppingText } from './notices'

const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

const done = (terminalId: string, receivedAt = 100) =>
  statusEvent({ state: 'done', outcome: 'success', receivedAt, terminalId })

describe('moving a card into a column', () => {
  it('starts the column rules and ends each run when its agent is done', async () => {
    const h = createServiceHarness({ data: board() })
    expect(await h.send(moveToReview('card-notes'))).toMatchObject({ ok: true })
    await h.service.idle()

    // Review holds two enabled rules and a disabled one: only the enabled ones start.
    expect(h.host.calls.map((call) => call.method)).toEqual(['agentLaunch', 'workspaceCreate'])
    const [existing, created] = await h.runs()
    expect(existing).toMatchObject({
      ruleId: 'rule-review',
      state: 'running',
      terminalId: 'term-1'
    })
    expect(created).toMatchObject({
      ruleId: 'rule-risks',
      state: 'running',
      workspaceId: 'ws-new-2'
    })

    await h.service.onAgentStatus(
      statusEvent({ state: 'blocked', receivedAt: 10, terminalId: 'term-1' })
    )
    expect((await h.runOf('card-notes', 'rule-review'))?.state).toBe('needs-you')
    await h.service.onAgentStatus(done('term-1'))
    await h.service.onAgentStatus(
      statusEvent({
        state: 'done',
        outcome: 'success',
        receivedAt: 100,
        workspaceListId: 'ws-new-2'
      })
    )
    expect((await h.runs()).map((run) => run.state)).toEqual(['done', 'done'])
    expect(h.host.calls).toHaveLength(2)
  })

  it('a launch that is still under way never holds up a command', async () => {
    const h = createServiceHarness({ data: singleRuleBoard() })
    const launch = h.host.holdNext('agentLaunch')
    await h.send(moveToReview('card-notes'))
    await tick() // the pass has made its call, which waits for the test

    const added = await h.send({ type: 'card.add', columnId: 'col-todo', title: 'Plan the demo' })
    expect(added.ok).toBe(true)
    expect((await h.runOf('card-notes', 'rule-review'))?.state).toBe('launching')

    launch.release()
    await h.service.idle()
    expect((await h.runOf('card-notes', 'rule-review'))?.state).toBe('running')
  })

  it('applies an event that arrived before the launch result once the run is recorded', async () => {
    const h = createServiceHarness({ data: singleRuleBoard() })
    const launch = h.host.holdNext('agentLaunch')
    await h.send(moveToReview('card-notes'))
    await tick()

    await h.service.onAgentStatus(done('term-1'))
    expect((await h.runOf('card-notes', 'rule-review'))?.state).toBe('launching')
    launch.release()
    await h.service.idle()
    expect((await h.runOf('card-notes', 'rule-review'))?.state).toBe('done')
    expect(h.storage.values.get('board')).toMatchObject({ runs: [{ state: 'done' }] })
    expect(h.pushed.at(-1)).toBe((await h.data()).revision)
  })

  it('a run dismissed while it launches stays dismissed, and the run behind it starts', async () => {
    const h = createServiceHarness({ data: singleRuleBoard() })
    const launch = h.host.holdNext('agentLaunch')
    await h.send(moveToReview('card-notes'))
    await h.send(moveToReview('card-login'))
    await tick()
    const first = await h.runOf('card-notes', 'rule-review')
    expect(first?.state).toBe('launching')

    await h.send({ type: 'run.dismiss', runId: first?.id ?? '' })
    // The first launch is still waiting for Orca; the one behind it starts all the same.
    await vi.waitFor(async () => {
      expect(await h.runOf('card-login', 'rule-review')).toMatchObject({ state: 'running' })
    })

    launch.release()
    await h.service.idle()
    expect(await h.runOf('card-notes', 'rule-review')).toMatchObject({ state: 'dismissed' })
    expect((await h.runs()).map((entry) => entry.state)).toEqual(['dismissed', 'running'])
  })
})

describe('one run in flight per rule', () => {
  it('queues the next run of a rule until the first one ends, then starts it', async () => {
    const h = createServiceHarness({ data: singleRuleBoard() })
    await h.send(moveToReview('card-notes'))
    await h.send(moveToReview('card-login'))
    await h.service.idle()
    expect(h.host.callsOf('agentLaunch')).toHaveLength(1)
    expect((await h.runOf('card-login', 'rule-review'))?.state).toBe('queued')

    await h.service.onAgentStatus(done('term-1'))
    await h.service.idle()
    expect(h.host.callsOf('agentLaunch')).toHaveLength(2)
    expect(await h.runOf('card-login', 'rule-review')).toMatchObject({
      state: 'running',
      terminalId: 'term-2'
    })
  })

  it('starts nothing twice when moves and events come in together', async () => {
    const h = createServiceHarness({ data: singleRuleBoard() })
    await Promise.all([
      h.send(moveToReview('card-notes')),
      h.service.load(),
      h.service.start(),
      h.service.onAgentStatus(done('term-9'))
    ])
    await h.service.idle()
    expect(h.host.callsOf('agentLaunch')).toHaveLength(1)
  })

  it('a dismissed run in flight frees its rule, and its later events change nothing', async () => {
    const h = createServiceHarness({ data: singleRuleBoard() })
    await h.send(moveToReview('card-notes'))
    await h.send(moveToReview('card-login'))
    await h.service.idle()
    const first = await h.runOf('card-notes', 'rule-review')

    await h.send({ type: 'run.dismiss', runId: first?.id ?? '' })
    await h.service.idle()
    expect(await h.runOf('card-login', 'rule-review')).toMatchObject({
      state: 'running',
      terminalId: 'term-2'
    })

    await h.service.onAgentStatus(done('term-1'))
    expect((await h.runOf('card-notes', 'rule-review'))?.state).toBe('dismissed')
    expect((await h.runOf('card-login', 'rule-review'))?.state).toBe('running')
  })
})

describe('when a launch fails', () => {
  it('goes on with the next run of another rule, and the failed rule works on the next move', async () => {
    const h = createServiceHarness({ data: board() })
    h.host.failNext('agentLaunch', new HostError('action_failed', 'no workspace has this id'))
    await h.send(moveToReview('card-notes'))
    await h.service.idle()

    const failed = await h.runOf('card-notes', 'rule-review')
    expect(failed).toMatchObject({ state: 'failed' })
    expect(failed?.message).toBeTruthy()
    expect((await h.runOf('card-notes', 'rule-risks'))?.state).toBe('running')

    await h.send(moveToReview('card-login'))
    await h.service.idle()
    expect((await h.runOf('card-login', 'rule-review'))?.state).toBe('running')
  })

  it('a failed run frees its rule for the one queued behind it', async () => {
    const h = createServiceHarness({ data: singleRuleBoard() })
    await h.send(moveToReview('card-notes'))
    await h.send(moveToReview('card-login'))
    await h.service.idle()
    await h.service.onAgentStatus(
      statusEvent({ state: 'done', outcome: 'failure', receivedAt: 50, terminalId: 'term-1' })
    )
    await h.service.idle()
    expect((await h.runOf('card-notes', 'rule-review'))?.state).toBe('failed')
    expect((await h.runOf('card-login', 'rule-review'))?.state).toBe('running')
  })
})

describe('a rule that is switched off', () => {
  it('has its queued run dismissed, without a call to Orca, when its turn comes', async () => {
    const h = createServiceHarness({ data: singleRuleBoard() })
    await h.send(moveToReview('card-notes'))
    await h.send(moveToReview('card-login'))
    await h.service.idle()
    expect(h.host.calls).toHaveLength(1)

    await h.send({ type: 'rule.update', ruleId: 'rule-review', enabled: false })
    await h.service.idle()
    expect((await h.runOf('card-login', 'rule-review'))?.state).toBe('queued')

    await h.service.onAgentStatus(done('term-1'))
    await h.service.idle()
    expect(await h.runOf('card-login', 'rule-review')).toMatchObject({
      state: 'dismissed',
      message: 'Rule disabled'
    })
    expect(h.host.calls).toHaveLength(1)
  })

  it('is not started by a pass that chose the run before the rule was switched off', async () => {
    const h = createServiceHarness({ data: singleRuleBoard() })
    await h.service.start()
    const reading = h.storage.holdNext('get', 'desc:card-notes')
    await h.send(moveToReview('card-notes'))
    await tick() // the pass has chosen the run and waits for the description

    // Keep the chain busy so the switch-off is queued before the pass records `launching`.
    const busy = h.storage.holdNext('set', 'desc:card-notes')
    const saving = h.service.setDescription('card-notes', 'Notes', page(1))
    await tick()
    const off = h.service.command({
      command: { type: 'rule.update', ruleId: 'rule-review', enabled: false }
    })
    await tick()
    reading.release()
    await tick()
    busy.release()
    await Promise.all([saving, off])
    await h.service.idle()

    expect(h.host.calls).toEqual([])
    expect((await h.runOf('card-notes', 'rule-review'))?.state).toBe('dismissed')
  })
})

describe('the history of a card', () => {
  it('keeps the latest runs only, once a run has ended', async () => {
    const host = createFakeHost()
    host.setAgents('ws-main', [{ terminalId: 'term-1', agent: 'claude', state: 'working' }])
    const finished = Array.from({ length: LIMITS.historyPerCard }, (_, index) =>
      run({ id: `old-${index}`, attempt: index, state: 'done' })
    )
    const live = run({ id: 'live', attempt: 99, state: 'running', terminalId: 'term-1' })
    const h = createServiceHarness({ data: board({ runs: [...finished, live] }), host })
    expect(await h.runs()).toHaveLength(LIMITS.historyPerCard + 1)

    await h.service.onAgentStatus(done('term-1'))
    const runs = await h.runs()
    expect(runs).toHaveLength(LIMITS.historyPerCard)
    expect(runs.some((entry) => entry.id === 'old-0')).toBe(false)
    expect(runs.at(-1)).toMatchObject({ id: 'live', state: 'done' })
  })
})

describe('stopping the plugin', () => {
  it('lets a launch under way record how it ended, then refuses commands and ignores events', async () => {
    const h = createServiceHarness({ data: singleRuleBoard() })
    const launch = h.host.holdNext('agentLaunch')
    await h.send(moveToReview('card-notes'))
    await tick()

    const stopping = h.service.stop()
    launch.release()
    await stopping
    expect((await h.runOf('card-notes', 'rule-review'))?.state).toBe('running')

    const reply = await h.service.command({
      command: { type: 'card.add', columnId: 'col-todo', title: 'Plan the demo' }
    })
    expect(reply).toMatchObject({ ok: false, error: stoppingText() })
    await h.service.onAgentStatus(done('term-1'))
    expect((await h.runOf('card-notes', 'rule-review'))?.state).toBe('running')
  })

  it('starts nothing more, though runs are still queued', async () => {
    const h = createServiceHarness({ data: singleRuleBoard() })
    const launch = h.host.holdNext('agentLaunch')
    await h.send(moveToReview('card-notes'))
    await h.send(moveToReview('card-login'))
    await tick() // the first run is launching, the second waits for its rule

    const stopping = h.service.stop()
    launch.release()
    await stopping
    // The first launch ended and freed the rule, but nothing starts after a stop.
    expect(h.host.callsOf('agentLaunch')).toHaveLength(1)
    expect((await h.runs()).map((entry) => entry.state)).toEqual(['running', 'queued'])
  })
})

describe('a launch that is slow, or never answers', () => {
  it('holds up the runs of its own rule only: the other rules go on, run after run', async () => {
    const h = createServiceHarness({ data: board() })
    h.host.holdNext('agentLaunch') // Review's first rule never gets its answer
    await h.send(moveToReview('card-notes'))

    // One move, one pass: the second rule starts though the first one is stuck in the same pass.
    await vi.waitFor(async () => {
      expect(await h.runOf('card-notes', 'rule-risks')).toMatchObject({ state: 'running' })
    })
    expect(await h.runOf('card-notes', 'rule-review')).toMatchObject({ state: 'launching' })
    await h.send(moveToReview('card-login'))
    // The second rule's next run waits for the first, and starts as soon as it ends, though the
    // first rule is still stuck.
    expect(await h.runOf('card-login', 'rule-risks')).toMatchObject({ state: 'queued' })
    await h.service.onAgentStatus(
      statusEvent({ state: 'done', outcome: 'success', receivedAt: 5, workspaceListId: 'ws-new-2' })
    )
    await vi.waitFor(async () => {
      expect(await h.runOf('card-login', 'rule-risks')).toMatchObject({ state: 'running' })
    })
    expect(await h.runOf('card-login', 'rule-review')).toMatchObject({ state: 'queued' })
  })

  it('starts the next run of a rule when a launch fails, with nothing else to set it off', async () => {
    const h = createServiceHarness({ data: singleRuleBoard() })
    const launch = h.host.holdNext('agentLaunch')
    await h.send(moveToReview('card-notes'))
    await h.send(moveToReview('card-login'))
    await tick()
    expect((await h.runs()).map((entry) => entry.state)).toEqual(['launching', 'queued'])

    launch.fail(new HostError('action_failed', 'no workspace has this id'))
    await vi.waitFor(async () => {
      expect((await h.runs()).map((entry) => entry.state)).toEqual(['failed', 'running'])
    })
  })
})
