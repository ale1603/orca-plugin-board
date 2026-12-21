import { describe, expect, it } from 'vitest'
import { createHostPort, HOST_PROMPT_MAX, HostError, toHostError } from './host-port'

// A host whose replies are scripted by method name; every call is recorded.
function scripted(replies: Record<string, unknown>) {
  const sent: { method: string; params: unknown }[] = []
  const port = createHostPort({
    async call(method, params) {
      sent.push({ method, params })
      const reply = replies[method]
      if (reply instanceof Error) {
        throw reply
      }
      return reply
    }
  })
  return { port, sent }
}

describe('the params sent to Orca', () => {
  it('agent.launch: workspace, agent and prompt, nothing else', async () => {
    const { port, sent } = scripted({ 'agent.launch': { terminalId: 'term-9' } })
    const result = await port.agentLaunch({ workspaceId: 'ws-1', agent: 'claude', prompt: 'Do it' })
    expect(result).toEqual({ terminalId: 'term-9' })
    expect(sent).toEqual([
      { method: 'agent.launch', params: { workspaceId: 'ws-1', agent: 'claude', prompt: 'Do it' } }
    ])
  })

  it('workspace.create: sends the host and the name only when there is one, and never a setup choice', async () => {
    const { port, sent } = scripted({
      'workspace.create': { workspaceId: 'ws-2', terminalId: 't' }
    })
    expect(await port.workspaceCreate({ projectId: 'p', agent: 'codex', prompt: 'Go' })).toEqual({
      workspaceId: 'ws-2'
    })
    await port.workspaceCreate({ projectId: 'p', name: 'fix-it', agent: 'codex', prompt: 'Go' })
    await port.workspaceCreate({
      projectId: 'p',
      hostId: 'ssh:box',
      name: 'fix-it',
      agent: 'codex',
      prompt: 'Go'
    })
    expect(sent.map((call) => call.params)).toStrictEqual([
      { projectId: 'p', agent: 'codex', prompt: 'Go' },
      { projectId: 'p', name: 'fix-it', agent: 'codex', prompt: 'Go' },
      { projectId: 'p', hostId: 'ssh:box', name: 'fix-it', agent: 'codex', prompt: 'Go' }
    ])
  })

  it('refuses a prompt longer than Orca accepts without calling it', async () => {
    const { port, sent } = scripted({
      'agent.launch': { terminalId: 't' },
      'workspace.create': { workspaceId: 'w' }
    })
    const edge = 'p'.repeat(HOST_PROMPT_MAX)
    await port.agentLaunch({ workspaceId: 'w', agent: 'claude', prompt: edge })
    await port.workspaceCreate({ projectId: 'p', agent: 'claude', prompt: edge })
    expect(sent).toHaveLength(2)
    const tooLong = `${edge}x`
    await expect(
      port.agentLaunch({ workspaceId: 'w', agent: 'claude', prompt: tooLong })
    ).rejects.toMatchObject({ code: 'invalid_params' })
    await expect(
      port.workspaceCreate({ projectId: 'p', agent: 'claude', prompt: tooLong })
    ).rejects.toMatchObject({ code: 'invalid_params' })
    expect(sent).toHaveLength(2)
  })

  it('agents.list: asks for one workspace when given one', async () => {
    const { port, sent } = scripted({ 'agents.list': { agents: [] } })
    await port.agentsList({ workspaceId: 'ws-1' })
    await port.agentsList()
    expect(sent.map((call) => call.params)).toEqual([{ workspaceId: 'ws-1' }, {}])
  })
})

describe('the replies from Orca', () => {
  it('reads the lists', async () => {
    const { port } = scripted({
      'workspace.list': {
        workspaces: [
          { id: 'w1', kind: 'worktree', name: 'main', projectId: 'p1', hostId: null, path: '/x' }
        ],
        truncated: false
      },
      'project.list': {
        projects: [{ id: 'p1', name: 'app', kind: 'git', hostId: 'local', path: '/x' }],
        truncated: true
      },
      'agents.list': {
        agents: [
          { terminalId: 't1', title: 'x', agent: 'claude', state: 'working', stateStartedAt: 1 },
          { terminalId: null, title: null, agent: null, state: 'done', stateStartedAt: 2 }
        ]
      }
    })
    expect(await port.workspaceList()).toEqual({
      workspaces: [{ id: 'w1', name: 'main', projectId: 'p1', hostId: null, path: '/x' }],
      truncated: false
    })
    expect(await port.projectList()).toEqual({
      projects: [{ id: 'p1', name: 'app', kind: 'git', hostId: 'local', hidden: false }],
      truncated: true
    })
    expect(await port.agentsList()).toEqual([
      { terminalId: 't1', agent: 'claude', state: 'working' },
      { terminalId: null, agent: null, state: 'done' }
    ])
  })

  it('accepts rows with an empty name, which Orca allows', async () => {
    const { port } = scripted({
      'workspace.list': {
        workspaces: [{ id: 'w1', name: '', projectId: '', hostId: null }],
        truncated: false
      },
      'project.list': {
        projects: [{ id: 'p1', name: '', kind: 'git', hostId: 'local' }],
        truncated: false
      }
    })
    expect((await port.workspaceList()).workspaces[0]).toMatchObject({ id: 'w1', name: '' })
    expect((await port.projectList()).projects[0]).toMatchObject({ id: 'p1', name: '' })
  })

  it('treats a list that does not say it is complete as incomplete', async () => {
    const { port } = scripted({ 'workspace.list': { workspaces: [] } })
    expect((await port.workspaceList()).truncated).toBe(true)
  })

  it.each([
    ['agent.launch', { terminalId: '' }],
    ['agent.launch', { terminalId: 7 }],
    ['agent.launch', {}],
    ['agent.launch', null],
    ['agent.launch', 'started']
  ])('refuses a launch reply that is not {terminalId}: %s %j', async (method, reply) => {
    const { port } = scripted({ [method]: reply })
    await expect(
      port.agentLaunch({ workspaceId: 'w', agent: 'claude', prompt: 'x' })
    ).rejects.toMatchObject({ code: 'invalid_reply' })
  })

  it('refuses a workspace.create reply without an id, and a list with a malformed row', async () => {
    const { port } = scripted({
      'workspace.create': { terminalId: 't' },
      'workspace.list': { workspaces: [{ name: 'no id' }], truncated: false },
      'agents.list': { agents: [{ terminalId: 't', state: 5 }] }
    })
    await expect(
      port.workspaceCreate({ projectId: 'p', agent: 'a', prompt: 'x' })
    ).rejects.toMatchObject({
      code: 'invalid_reply'
    })
    await expect(port.workspaceList()).rejects.toMatchObject({ code: 'invalid_reply' })
    await expect(port.agentsList()).rejects.toMatchObject({ code: 'invalid_reply' })
  })
})

describe('errors from Orca', () => {
  it('keeps the code, the message and the retry delay', async () => {
    const error = Object.assign(new Error('slow down'), {
      code: 'rate_limited',
      retryable: true,
      retryAfterMs: 1_500
    })
    const { port } = scripted({ 'agent.launch': error })
    const caught = await port
      .agentLaunch({ workspaceId: 'w', agent: 'claude', prompt: 'x' })
      .catch((reason: unknown) => reason)
    expect(caught).toBeInstanceOf(HostError)
    expect(caught).toMatchObject({
      code: 'rate_limited',
      message: 'slow down',
      retryAfterMs: 1_500
    })
  })

  it('treats an error without a code as action_failed', () => {
    expect(toHostError(new Error('boom'))).toMatchObject({ code: 'action_failed', message: 'boom' })
    expect(toHostError('plain text')).toMatchObject({
      code: 'action_failed',
      message: 'plain text'
    })
    expect(toHostError({ code: 42, message: 7, retryAfterMs: 'soon' })).toMatchObject({
      code: 'action_failed',
      message: 'Orca gave no reason.',
      retryAfterMs: undefined
    })
  })
})
