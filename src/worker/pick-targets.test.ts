import { describe, expect, it } from 'vitest'
import { createFakeHost } from '../../test/fake-host'
import { createFakeSystem } from '../../test/fake-system'
import { HostError, type HostPort } from './host-port'
import { pickTargets } from './pick-targets'

const agents = [
  { terminalId: 't-1', agent: 'codex', state: 'working' },
  { terminalId: 't-2', agent: 'claude', state: 'done' },
  { terminalId: 't-3', agent: 'codex', state: 'done' },
  { terminalId: null, agent: null, state: 'done' }
]

// Orca with the invented workspaces and projects, and these agents running.
const orcaWithAgents = () => {
  const host = createFakeHost()
  host.setAgents('', agents)
  return host
}

describe('what the rule editor can pick', () => {
  it('lists workspaces, git projects with their host, and each agent id once', async () => {
    const host = orcaWithAgents()
    expect(await pickTargets(host.port, () => {})).toEqual({
      workspaces: [{ id: 'ws-main', name: 'main', projectId: 'proj-app', hostId: 'local' }],
      projects: [{ id: 'proj-app', name: 'app', hostId: 'local' }],
      agents: ['claude', 'codex'],
      bots: [],
      failed: []
    })
  })

  it('leaves out a project that cannot host a new workspace or that the person hid', async () => {
    const lists: Pick<HostPort, 'workspaceList' | 'projectList' | 'agentsList'> = {
      workspaceList: async () => ({ workspaces: [], truncated: false }),
      projectList: async () => ({
        projects: [
          { id: 'p-git', name: 'api', kind: 'git', hostId: 'ssh:box', hidden: false },
          { id: 'p-dir', name: 'notes', kind: 'folder', hostId: 'local', hidden: false },
          { id: 'p-nohost', name: 'lost', kind: 'git', hostId: null, hidden: false },
          { id: 'p-hidden', name: 'old', kind: 'git', hostId: 'local', hidden: true }
        ],
        truncated: false
      }),
      agentsList: async () => []
    }
    expect((await pickTargets(lists, () => {})).projects).toEqual([
      { id: 'p-git', name: 'api', hostId: 'ssh:box' }
    ])
  })

  it.each([
    ['workspaceList', 'workspaces'],
    ['projectList', 'projects'],
    ['agentsList', 'agents']
  ] as const)('still answers with the other two when %s fails', async (method, field) => {
    const host = orcaWithAgents()
    host.failNext(method, new HostError('unavailable', 'Orca is busy'))
    const logs: string[] = []

    const picked = await pickTargets(host.port, (message) => logs.push(message))
    const whole = await pickTargets(orcaWithAgents().port, () => {})
    expect(picked[field]).toEqual([])
    expect(picked.failed).toEqual([field])
    for (const other of ['workspaces', 'projects', 'agents'] as const) {
      if (other !== field) {
        expect(picked[other]).toEqual(whole[other])
      }
    }
    expect(logs).toEqual([expect.stringContaining(`Could not list ${field}: Orca is busy`)])
  })

  it('never throws, not even when a call throws before it returns', async () => {
    const broken: Pick<HostPort, 'workspaceList' | 'projectList' | 'agentsList'> = {
      workspaceList: () => {
        throw new Error('not a promise')
      },
      projectList: () => Promise.reject(new Error('rejected')),
      agentsList: () => Promise.reject('plain text')
    }
    const logs: string[] = []
    expect(await pickTargets(broken, (message) => logs.push(message))).toEqual({
      workspaces: [],
      projects: [],
      agents: [],
      bots: [],
      failed: ['workspaces', 'projects', 'agents']
    })
    expect(logs).toHaveLength(3)
  })
})

describe('the bots the rule editor offers', () => {
  it('are the workspaces under .orca/bots, with the agent their bot.json names', async () => {
    const host = createFakeHost()
    host.setWorkspaces([
      { id: 'ws-main', name: 'main', projectId: 'proj-app', hostId: 'local', path: '/h/code/app' },
      {
        id: 'folder:7',
        name: 'reviewer',
        projectId: null,
        hostId: null,
        path: '/h/.orca/bots/reviewer'
      }
    ])
    const system = createFakeSystem()
    system.file('/h/.orca/bots/reviewer/bot.json', '{ "agent": "claude" }')

    const picked = await pickTargets(host.port, () => {}, system.port.readText)

    expect(picked.bots).toEqual([{ name: 'reviewer', workspaceId: 'folder:7', agent: 'claude' }])
    // The workspaces keep the shape of the protocol: no path goes to the panel.
    expect(picked.workspaces).toEqual([
      { id: 'ws-main', name: 'main', projectId: 'proj-app', hostId: 'local' },
      { id: 'folder:7', name: 'reviewer', projectId: null, hostId: null }
    ])
  })
})
