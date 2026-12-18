import { describe, expect, it, vi } from 'vitest'
import { board, run } from '../shared/test-data'
import type { Run } from '../shared/types'
import { createFakeHost, statusEvent } from '../../test/fake-host'
import {
  createServiceHarness,
  moveToReview,
  singleRuleBoard,
  type ServiceHarness
} from '../../test/service-harness'

const inMain = (overrides: Partial<Run> = {}) =>
  run({ id: 'run-1', state: 'running', terminalId: 'term-1', workspaceId: 'ws-main', ...overrides })

// The panel loads more than 30 s after the last check, so the live runs are checked again; the
// test then holds Orca's `agents.list` answer, already made, until `release`.
async function checkHeld(h: ServiceHarness): Promise<{ release(): void }> {
  const asked = h.host.callsOf('agentsList').length
  const held = h.host.holdNext('agentsList')
  h.advance(31_000)
  await h.service.load()
  await vi.waitFor(() => expect(h.host.callsOf('agentsList')).toHaveLength(asked + 1))
  return held
}

describe('a run whose terminal Orca has not named yet', () => {
  // Orca lists an agent only once it reports, so right after a launch the fake host lists none.
  it('is not closed when the panel loads right after its launch, and the next card waits', async () => {
    const h = createServiceHarness({ data: singleRuleBoard() })
    await h.service.load()
    h.advance(31_000)
    expect((await h.send(moveToReview('card-notes'))).ok).toBe(true)
    expect((await h.send(moveToReview('card-login'))).ok).toBe(true)
    await h.service.idle()
    // The `running` record was pushed; the open panel loads, and the live runs are checked.
    await h.service.load()
    await h.service.idle()
    expect(await h.runOf('card-notes', 'rule-review')).toMatchObject({ state: 'running' })
    expect(await h.runOf('card-login', 'rule-review')).toMatchObject({ state: 'queued' })
    expect(h.host.callsOf('agentLaunch')).toHaveLength(1)
  })

  it('is not closed by a worker that starts again over the same storage', async () => {
    const first = createServiceHarness({ data: singleRuleBoard() })
    await first.send(moveToReview('card-notes'))
    await first.send(moveToReview('card-login'))
    await first.service.idle()

    const h = createServiceHarness({ storage: first.storage })
    await h.service.load()
    await h.service.idle()
    expect(await h.runOf('card-notes', 'rule-review')).toMatchObject({ state: 'running' })
    expect(h.host.callsOf('agentLaunch')).toEqual([])
  })

  // Its card could otherwise be deleted with the run open: no Dismiss left, the rule held for good.
  it('keeps its card until it is dismissed, then the rule takes the next card', async () => {
    const h = createServiceHarness({ data: singleRuleBoard() })
    await h.send(moveToReview('card-notes'))
    await h.service.idle()
    const open = await h.runOf('card-notes', 'rule-review')
    expect(open?.state).toBe('running')
    expect(await h.send({ type: 'card.delete', cardId: 'card-notes' })).toMatchObject({
      ok: false,
      error: 'This card has a run in progress. Dismiss it under Runs in the card first.'
    })
    expect((await h.send({ type: 'run.dismiss', runId: open?.id ?? '' })).ok).toBe(true)
    expect((await h.send({ type: 'card.delete', cardId: 'card-notes' })).ok).toBe(true)
    await h.send(moveToReview('card-login'))
    await h.service.idle()
    expect(await h.runOf('card-login', 'rule-review')).toMatchObject({ state: 'running' })
    expect(h.host.callsOf('agentLaunch')).toHaveLength(2)
  })

  it('is not closed by an answer Orca gave before its first report arrived', async () => {
    const h = createServiceHarness({ data: board({ runs: [inMain()] }) })
    await h.service.load()
    const held = await checkHeld(h)
    await h.service.onAgentStatus(
      statusEvent({ state: 'working', receivedAt: 10, terminalId: 'term-1' })
    )
    held.release()
    await h.service.idle()
    expect((await h.runs())[0]).toMatchObject({ state: 'running', reported: true })
  })
})

describe('the check when the panel loads', () => {
  it('does not undo an event that came while Orca was answering', async () => {
    const host = createFakeHost()
    host.setAgents('ws-main', [{ terminalId: 'term-1', agent: 'claude', state: 'working' }])
    const h = createServiceHarness({ data: board({ runs: [inMain()] }), host })
    await h.service.load()
    const held = await checkHeld(h)
    // The agent asks the person something while Orca's answer ("working") is on its way.
    await h.service.onAgentStatus(
      statusEvent({ state: 'blocked', receivedAt: 5_000_000, terminalId: 'term-1' })
    )
    held.release()
    await h.service.idle()
    expect((await h.runs())[0]?.state).toBe('needs-you')
  })

  it('does not take a full agents list as all there is', async () => {
    const host = createFakeHost()
    // Orca answers at most 50 agents, newest first, and does not say it cut the list.
    host.setAgents(
      'ws-main',
      Array.from({ length: 50 }, (_, index) => ({
        terminalId: `term-newer-${index}`,
        agent: 'claude',
        state: 'done'
      }))
    )
    const data = board({
      runs: [
        inMain({ id: 'run-live', terminalId: 'term-live', reported: true }),
        run({ id: 'run-next', cardId: 'card-login', state: 'queued' })
      ]
    })
    const h = createServiceHarness({ data, host })
    await h.service.load()
    await h.service.idle()
    expect((await h.runs()).map((entry) => entry.state)).toEqual(['running', 'queued'])
    expect(host.callsOf('agentLaunch')).toEqual([])
  })
})
