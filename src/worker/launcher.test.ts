import { describe, expect, it } from 'vitest'
import { LIMITS } from '../shared/limits'
import { board, card, rule, run, withRules } from '../shared/test-data'
import { createLaunchHarness } from '../../test/launch-harness'
import { HOST_PROMPT_MAX, HostError } from './host-port'
import { launchQueued, launchRun } from './launcher'

const reviewPrompt =
  'Review the card and list risks\n\nCard: Write the release notes\nColumn: Review'

describe('launching a run in an existing workspace', () => {
  it('stores launching before it calls Orca, then running with the terminal and workspace', async () => {
    const h = createLaunchHarness()
    await launchQueued(() => h.data, h.deps)
    expect(h.timeline).toEqual(['record:launching', 'call:agentLaunch', 'record:running'])
    const started = h.runById('run-1')
    expect(started).toMatchObject({
      state: 'running',
      terminalId: 'term-1',
      workspaceId: 'ws-main',
      updatedAt: 5_000
    })
    expect(started.message).toBeUndefined()
  })

  it('sends exactly the workspace, agent and prompt of the rule', async () => {
    const h = createLaunchHarness()
    await launchQueued(() => h.data, h.deps)
    expect(h.host.calls).toEqual([
      {
        method: 'agentLaunch',
        params: { workspaceId: 'ws-main', agent: 'claude', prompt: reviewPrompt }
      }
    ])
  })

  it('puts the card description after the rule prompt', async () => {
    const h = createLaunchHarness()
    h.descriptions.set('card-notes', 'Cover the new export option.')
    await launchQueued(() => h.data, h.deps)
    expect(h.host.callsOf('agentLaunch')[0]?.params).toMatchObject({
      prompt: `${reviewPrompt}\n\nDescription:\nCover the new export option.`
    })
  })
})

describe('launching a run in a new workspace', () => {
  const risks = run({ id: 'run-risks', ruleId: 'rule-risks' })

  it('creates a workspace named from the template, with the agent and prompt', async () => {
    const h = createLaunchHarness(board({ runs: [risks] }))
    await launchQueued(() => h.data, h.deps)
    expect(h.host.calls).toEqual([
      {
        method: 'workspaceCreate',
        params: {
          projectId: 'proj-app',
          name: 'review-Write the release notes',
          agent: 'codex',
          prompt: 'List the security risks\n\nCard: Write the release notes\nColumn: Review'
        }
      }
    ])
    const started = h.runById('run-risks')
    expect(started).toMatchObject({ state: 'running', workspaceId: 'ws-new-1' })
    expect(started).not.toHaveProperty('terminalId')
  })

  it('sends the host of the rule target when it names one, and none otherwise', async () => {
    const onHost = rule({
      id: 'rule-risks',
      agent: 'codex',
      target: { mode: 'new', projectId: 'proj-app', hostId: 'local' }
    })
    const h = createLaunchHarness(withRules(board({ runs: [risks] }), 'col-review', [onHost]))
    await launchQueued(() => h.data, h.deps)
    expect(h.host.callsOf('workspaceCreate')[0]?.params).toMatchObject({ hostId: 'local' })
    expect(h.runById('run-risks').state).toBe('running')

    const plain = createLaunchHarness(board({ runs: [risks] }))
    await launchQueued(() => plain.data, plain.deps)
    expect(plain.host.callsOf('workspaceCreate')[0]?.params).not.toHaveProperty('hostId')
  })

  it('fails the run when Orca does not know the project on that host', async () => {
    const wrongHost = rule({
      id: 'rule-risks',
      agent: 'codex',
      target: { mode: 'new', projectId: 'proj-app', hostId: 'ssh:elsewhere' }
    })
    const h = createLaunchHarness(withRules(board({ runs: [risks] }), 'col-review', [wrongHost]))
    await launchQueued(() => h.data, h.deps)
    expect(h.runById('run-risks').state).toBe('failed')
  })

  it('names the workspace after the card when the rule has no template', async () => {
    const plain = rule({
      id: 'rule-risks',
      agent: 'codex',
      target: { mode: 'new', projectId: 'proj-app' }
    })
    const h = createLaunchHarness(withRules(board({ runs: [risks] }), 'col-review', [plain]))
    await launchQueued(() => h.data, h.deps)
    expect(h.host.callsOf('workspaceCreate')[0]?.params).toMatchObject({
      name: 'Write the release notes'
    })
  })

  it('leaves the name out when the title is blank after cleaning', async () => {
    const plain = rule({
      id: 'rule-risks',
      agent: 'codex',
      target: { mode: 'new', projectId: 'proj-app' }
    })
    const h = createLaunchHarness(
      withRules(board({ cards: [card({ title: '\u200b\u200b' })], runs: [risks] }), 'col-review', [
        plain
      ])
    )
    await launchQueued(() => h.data, h.deps)
    expect(h.host.callsOf('workspaceCreate')[0]?.params).not.toHaveProperty('name')
    expect(h.runById('run-risks').state).toBe('running')
  })
})

describe('the queue', () => {
  const second = run({ id: 'run-2', moveSeq: 2 })

  it('starts one run per rule at a time and the next one when the first has ended', async () => {
    const h = createLaunchHarness(board({ runs: [run(), second] }))
    await launchQueued(() => h.data, h.deps)
    expect(h.host.calls).toHaveLength(1)
    expect(h.runById('run-2').state).toBe('queued')

    h.setRunState('run-1', 'done')
    await launchQueued(() => h.data, h.deps)
    expect(h.host.calls).toHaveLength(2)
    expect(h.runById('run-2').state).toBe('running')
  })

  it('starts the runs of different rules in the same pass', async () => {
    const h = createLaunchHarness(
      board({ runs: [run(), run({ id: 'run-2', ruleId: 'rule-risks' })] })
    )
    await launchQueued(() => h.data, h.deps)
    expect(h.host.calls.map((call) => call.method)).toEqual(['agentLaunch', 'workspaceCreate'])
  })

  it('goes on to the next run of a rule when the first one fails to start', async () => {
    const h = createLaunchHarness(board({ runs: [run(), second] }))
    h.host.failNext('agentLaunch', new HostError('action_failed', 'no workspace has this id'))
    await launchQueued(() => h.data, h.deps)
    expect(h.runById('run-1').state).toBe('failed')
    expect(h.runById('run-2').state).toBe('running')
    expect(h.host.callsOf('agentLaunch')).toHaveLength(2)
  })

  it('tries each run once per pass, even if the caller never shows what was recorded', async () => {
    const h = createLaunchHarness()
    const forgetful = { ...h.deps, record: async () => true }
    await launchQueued(() => h.data, forgetful)
    expect(h.host.calls).toHaveLength(1)
  })

  it('does not start a failed run again on a later pass', async () => {
    const h = createLaunchHarness()
    h.host.failNext('agentLaunch', new HostError('rate_limited', 'slow down', 1000))
    await launchQueued(() => h.data, h.deps)
    await launchQueued(() => h.data, h.deps)
    expect(h.host.calls).toHaveLength(1)
    expect(h.runById('run-1').state).toBe('failed')
  })

  it('ignores a run that is not queued', async () => {
    const h = createLaunchHarness(board({ runs: [run({ state: 'running' })] }))
    await launchRun(run({ state: 'running' }), h.data, h.deps)
    expect(h.host.calls).toHaveLength(0)
    expect(h.timeline).toEqual([])
  })
})

describe('a queued run whose rule is gone or off when its turn comes', () => {
  it('is dismissed with a message and never launched', async () => {
    const h = createLaunchHarness(
      board({
        runs: [
          run({ ruleId: 'rule-draft' }),
          run({ id: 'run-2', ruleId: 'rule-draft', moveSeq: 2 })
        ]
      })
    )
    await launchQueued(() => h.data, h.deps)
    expect(h.host.calls).toHaveLength(0)
    expect(h.runById('run-1')).toMatchObject({ state: 'dismissed', message: 'Rule disabled' })
    expect(h.runById('run-2')).toMatchObject({ state: 'dismissed', message: 'Rule disabled' })
  })

  it('does not hold back the runs of other rules', async () => {
    const h = createLaunchHarness(
      board({ runs: [run({ ruleId: 'rule-draft' }), run({ id: 'run-2', ruleId: 'rule-risks' })] })
    )
    await launchQueued(() => h.data, h.deps)
    expect(h.host.calls).toHaveLength(1)
    expect(h.runById('run-2').state).toBe('running')
  })

  it('also covers a rule that was deleted', async () => {
    const h = createLaunchHarness(board({ runs: [run({ ruleId: 'rule-deleted' })] }))
    await launchQueued(() => h.data, h.deps)
    expect(h.host.calls).toHaveLength(0)
    expect(h.runById('run-1')).toMatchObject({ state: 'dismissed', message: 'Rule disabled' })
  })

  it('dismisses a run whose card is gone', async () => {
    const h = createLaunchHarness(board({ cards: [], runs: [run()] }))
    await launchQueued(() => h.data, h.deps)
    expect(h.host.calls).toHaveLength(0)
    expect(h.runById('run-1')).toMatchObject({ state: 'dismissed', message: 'Card removed' })
  })
})

describe('the prompt limit of Orca', () => {
  it('is not below the cap of the launch text', () => {
    expect(LIMITS.launchPromptCap).toBeLessThanOrEqual(HOST_PROMPT_MAX)
  })

  it('is respected with every field at its limit', async () => {
    const long = withRules(
      board({ cards: [card({ title: 't'.repeat(LIMITS.title) })], runs: [run()] }),
      'col-review',
      [rule({ prompt: 'p'.repeat(LIMITS.prompt) })]
    )
    const h = createLaunchHarness(long)
    h.descriptions.set('card-notes', 'd'.repeat(LIMITS.description))
    await launchQueued(() => h.data, h.deps)
    // The fake host refuses a longer prompt, which would make the run fail.
    expect(h.runById('run-1').state).toBe('running')
    expect(h.host.callsOf('agentLaunch')).toHaveLength(1)
  })
})
