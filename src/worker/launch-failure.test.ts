import { describe, expect, it } from 'vitest'
import { board, rule, run, withRules } from '../shared/test-data'
import { createLaunchHarness } from '../../test/launch-harness'
import { HostError } from './host-port'
import { launchQueued } from './launcher'

const existing = () => createLaunchHarness()
const created = (target: { projectId: string }, agent = 'codex') =>
  createLaunchHarness(
    withRules(board({ runs: [run({ ruleId: 'rule-risks' })] }), 'col-review', [
      rule({ id: 'rule-risks', agent, target: { mode: 'new', ...target } })
    ])
  )

async function failsWith(error: HostError, expectedState: 'failed' | 'unknown' = 'failed') {
  const h = existing()
  h.host.failNext('agentLaunch', error)
  await launchQueued(() => h.data, h.deps)
  const result = h.runById('run-1')
  expect(result.state).toBe(expectedState)
  expect(result).not.toHaveProperty('terminalId')
  // One attempt, however it ended; nothing starts it again on its own.
  await launchQueued(() => h.data, h.deps)
  expect(h.host.calls).toHaveLength(1)
  return result.message ?? ''
}

describe('what a run says when Orca refuses to start it', () => {
  it('a setup script that needs a decision: says what to do in Orca', async () => {
    const message = await failsWith(
      new HostError(
        'action_failed',
        "this project's setup script needs a decision; pass setup: 'skip' or create it in Orca"
      )
    )
    expect(message).toContain('setup script needs a decision in Orca')
    expect(message).toContain('retry')
  })

  it('not permitted: points to the plugin permissions', async () => {
    const message = await failsWith(new HostError('not_permitted', 'not available here'))
    expect(message).toBe(
      "Orca did not allow this plugin to start agents. Check the plugin's permissions in Orca, then retry."
    )
    expect(await failsWith(new HostError('capability_denied', 'agent needs a capability'))).toBe(
      message
    )
  })

  it('rate limited: gives the delay Orca asked for, rounded up to whole seconds', async () => {
    expect(await failsWith(new HostError('rate_limited', 'slow down', 2_500))).toBe(
      'Orca is limiting how fast the plugin may call it. Retry in 3 s.'
    )
    expect(await failsWith(new HostError('rate_limited', 'slow down', 40))).toContain(
      'Retry in 1 s.'
    )
    expect(await failsWith(new HostError('rate_limited', 'slow down'))).toContain(
      'Retry in a moment.'
    )
  })

  it('workspace gone: asks for another workspace', async () => {
    const h = existing()
    h.host.removeWorkspace('ws-main')
    await launchQueued(() => h.data, h.deps)
    expect(h.runById('run-1')).toMatchObject({
      state: 'failed',
      message:
        'The workspace of this rule no longer exists. Pick another one in the rule, then retry.'
    })
    expect(h.host.calls).toHaveLength(1)
  })

  it('project gone: asks for another project', async () => {
    const h = created({ projectId: 'proj-missing' })
    await launchQueued(() => h.data, h.deps)
    expect(h.runById('run-1')).toMatchObject({
      state: 'failed',
      message:
        'The project of this rule no longer exists. Pick another one in the rule, then retry.'
    })
  })

  it('agent unknown to Orca: names the agent of the rule', async () => {
    const h = created({ projectId: 'proj-app' }, 'ghost-cli')
    await launchQueued(() => h.data, h.deps)
    expect(h.runById('run-1')).toMatchObject({
      state: 'failed',
      message: 'Orca does not know the agent "ghost-cli". Fix the agent in the rule, then retry.'
    })
  })

  it('anything else: keeps what Orca said', async () => {
    const h = created({ projectId: 'proj-notes' })
    await launchQueued(() => h.data, h.deps)
    expect(h.runById('run-1')).toMatchObject({
      state: 'failed',
      message: 'Orca could not start the agent: folder projects have no worktrees'
    })
    expect(await failsWith(new HostError('conflict', 'changed meanwhile'))).toBe(
      'Orca could not start the agent: changed meanwhile'
    )
    expect(await failsWith(new HostError('never_heard_of', 'odd'))).toBe(
      'Orca could not start the agent: odd'
    )
  })

  it("an error that is not Orca's still ends the run", async () => {
    const h = existing()
    h.host.port.agentLaunch = async () => {
      throw new TypeError('worker lost its connection')
    }
    await launchQueued(() => h.data, h.deps)
    expect(h.runById('run-1')).toMatchObject({
      state: 'failed',
      message: 'Orca could not start the agent: worker lost its connection'
    })
  })

  it('shortens a very long message from Orca', async () => {
    const message = await failsWith(new HostError('action_failed', `bad ${'x'.repeat(5_000)}`))
    expect(message.length).toBeLessThan(400)
  })
})

describe('when the outcome of the call is not known', () => {
  it.each(['timeout', 'cancelled', 'unavailable', 'invalid_reply'])(
    '%s: the run is unknown, not failed, so a retry is a choice',
    async (code) => {
      const message = await failsWith(new HostError(code, 'whatever'), 'unknown')
      expect(message).toBe(
        `Orca did not confirm whether the agent started (${code}). Check Orca, then retry if it did not.`
      )
    }
  )
})
