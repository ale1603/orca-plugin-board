import {
  HostError,
  type AgentInfo,
  type HostPort,
  type ProjectInfo,
  type WorkspaceInfo
} from '../src/worker/host-port'
import type {
  AgentStatusEvent,
  HostEvents,
  OrcaWorker,
  WorkspaceRemovedEvent
} from '../src/worker/orca-worker'

export type Method = keyof HostPort
export type HostCall = { method: Method; params: unknown }

// What happens to the next call of a method. `fail`: Orca refuses it before acting. `hold`: it
// acts at once but the reply waits for the test. `crash`: it acts and the reply never comes, as
// when the worker dies before it can record the result.
type Script =
  | { kind: 'fail'; error: HostError }
  | { kind: 'hold'; gate: Promise<void> }
  | { kind: 'crash' }

export type Hold = { release(): void; fail(error: unknown): void }

const PROMPT_MAX = 4096
const NAME_MAX = 200

// A host with a few invented workspaces and projects. It checks params the way Orca does (strict
// keys, prompt 1..4096, plain one-line names, known agents and ids, with Orca's messages), so a
// launcher that sends something Orca would refuse fails here.
export function createFakeHost(options: { timeline?: string[] } = {}) {
  const calls: HostCall[] = []
  const scripts = new Map<Method, Script[]>()
  const workspaces: WorkspaceInfo[] = [
    { id: 'ws-main', name: 'main', projectId: 'proj-app', hostId: 'local' }
  ]
  const projects: ProjectInfo[] = [
    { id: 'proj-app', name: 'app', kind: 'git', hostId: 'local', hidden: false },
    { id: 'proj-notes', name: 'notes', kind: 'folder', hostId: 'local', hidden: false }
  ]
  const agentsByWorkspace = new Map<string, AgentInfo[]>()
  const knownAgents = new Set(['claude', 'codex'])
  const flags = { truncated: false }
  let counter = 0

  const handlers: { [E in keyof HostEvents]: Set<(payload: HostEvents[E]) => void> } = {
    'agent.status.changed': new Set(),
    'workspace.removed': new Set()
  }

  const invalid = (message: string): never => {
    throw new HostError('invalid_params', message)
  }
  const onlyKeys = (params: object, allowed: string[]) => {
    for (const key of Object.keys(params)) {
      if (!allowed.includes(key)) {
        invalid(`${key}: unrecognized key`)
      }
    }
  }
  const checkPrompt = (prompt: string) => {
    if (prompt.length < 1 || prompt.length > PROMPT_MAX) {
      invalid(`prompt: must be 1 to ${PROMPT_MAX} characters`)
    }
  }
  const checkAgent = (agent: string) => {
    if (!knownAgents.has(agent)) {
      invalid('agent: unknown agent')
    }
  }
  const checkName = (name: string) => {
    const hidden = [...name].some((char) => {
      const code = char.codePointAt(0) ?? 0
      return (
        code < 0x20 ||
        (code >= 0x7f && code <= 0x9f) ||
        (code >= 0x200b && code <= 0x200f) ||
        (code >= 0x202a && code <= 0x202e) ||
        code === 0xfeff
      )
    })
    if (name.length > NAME_MAX || name.trim() === '' || hidden) {
      invalid('name: must be one line of plain text')
    }
  }

  // Validation and side effects run when the call is made; the script decides what the caller sees.
  async function perform<T>(method: Method, params: unknown, effect: () => T): Promise<T> {
    calls.push({ method, params })
    options.timeline?.push(`call:${method}`)
    const script = scripts.get(method)?.shift()
    if (script?.kind === 'fail') {
      throw script.error
    }
    const result = effect()
    if (script?.kind === 'crash') {
      return new Promise<T>(() => {})
    }
    if (script?.kind === 'hold') {
      await script.gate
    }
    return result
  }

  const script = (method: Method, entry: Script) => {
    scripts.set(method, [...(scripts.get(method) ?? []), entry])
  }

  const port: HostPort = {
    agentLaunch: (params) =>
      perform('agentLaunch', params, () => {
        onlyKeys(params, ['workspaceId', 'agent', 'prompt'])
        checkPrompt(params.prompt)
        checkAgent(params.agent)
        if (!workspaces.some((row) => row.id === params.workspaceId)) {
          throw new HostError('action_failed', 'no workspace has this id')
        }
        counter += 1
        return { terminalId: `term-${counter}` }
      }),

    workspaceCreate: (params) =>
      perform('workspaceCreate', params, () => {
        onlyKeys(params, ['projectId', 'hostId', 'name', 'agent', 'prompt'])
        checkPrompt(params.prompt)
        checkAgent(params.agent)
        if (params.name !== undefined) {
          checkName(params.name)
        }
        const project = projects.find((row) => row.id === params.projectId)
        if (!project || (params.hostId !== undefined && params.hostId !== project.hostId)) {
          throw new HostError('action_failed', 'no project has this id')
        }
        if (project.kind === 'folder') {
          throw new HostError('action_failed', 'folder projects have no worktrees')
        }
        counter += 1
        const id = `ws-new-${counter}`
        workspaces.push({ id, name: params.name ?? id, projectId: project.id, hostId: 'local' })
        return { workspaceId: id }
      }),

    workspaceList: () =>
      perform('workspaceList', {}, () => ({
        workspaces: [...workspaces],
        truncated: flags.truncated
      })),

    projectList: () =>
      perform('projectList', {}, () => ({ projects: [...projects], truncated: flags.truncated })),

    terminalFocus: (params) =>
      perform('terminalFocus', params, () => {
        onlyKeys(params, ['terminalId'])
        return { focused: true }
      }),

    workspaceOpen: (params) =>
      perform('workspaceOpen', params, () => {
        onlyKeys(params, ['workspaceId'])
        if (!workspaces.some((row) => row.id === params.workspaceId)) {
          throw new HostError('action_failed', 'no workspace has this id')
        }
      }),

    agentsList: (params) =>
      perform('agentsList', params ?? {}, () => {
        const workspaceId = params?.workspaceId
        if (workspaceId !== undefined && !workspaces.some((row) => row.id === workspaceId)) {
          throw new HostError('action_failed', 'no workspace has this id')
        }
        return [...(agentsByWorkspace.get(workspaceId ?? '') ?? [])]
      })
  }

  const events: OrcaWorker['events'] = {
    on(event, handler) {
      handlers[event].add(handler)
      return { dispose: () => void handlers[event].delete(handler) }
    }
  }

  return {
    port,
    events,
    calls,
    callsOf: (method: Method) => calls.filter((call) => call.method === method),
    failNext: (method: Method, error: HostError) => script(method, { kind: 'fail', error }),
    crashNext: (method: Method) => script(method, { kind: 'crash' }),
    holdNext(method: Method): Hold {
      let release = () => {}
      let fail = (_error: unknown) => {}
      const gate = new Promise<void>((resolve, reject) => {
        release = resolve
        fail = reject
      })
      script(method, { kind: 'hold', gate })
      return { release, fail }
    },
    setWorkspaces(rows: WorkspaceInfo[]) {
      workspaces.splice(0, workspaces.length, ...rows)
    },
    removeWorkspace(id: string) {
      const index = workspaces.findIndex((row) => row.id === id)
      if (index >= 0) {
        workspaces.splice(index, 1)
      }
    },
    setAgents(workspaceId: string, agents: AgentInfo[]) {
      agentsByWorkspace.set(workspaceId, agents)
    },
    setTruncated(truncated: boolean) {
      flags.truncated = truncated
    },
    emitStatus(event: AgentStatusEvent) {
      for (const handler of [...handlers['agent.status.changed']]) {
        handler(event)
      }
    },
    emitRemoved(event: WorkspaceRemovedEvent) {
      for (const handler of [...handlers['workspace.removed']]) {
        handler(event)
      }
    }
  }
}

export type FakeHost = ReturnType<typeof createFakeHost>

type StatusInput = {
  state: 'working' | 'blocked' | 'waiting' | 'done'
  receivedAt: number
  terminalId?: string
  workspaceId?: string | null
  workspaceListId?: string
  outcome?: NonNullable<AgentStatusEvent['mainAgent']>['outcome']
  // false: an event from a host that sends no `mainAgent`.
  mainAgent?: boolean
}

// An `agent.status.changed` payload. `mainAgent` mirrors `state` and carries `outcome`.
export function statusEvent(input: StatusInput): AgentStatusEvent {
  const { state, receivedAt, terminalId, workspaceListId, outcome } = input
  return {
    workspaceId: input.workspaceId ?? null,
    ...(workspaceListId === undefined ? {} : { workspaceListId }),
    paneKey: 'pane-1',
    ...(terminalId === undefined ? {} : { terminalId }),
    state,
    receivedAt,
    ...(input.mainAgent === false
      ? {}
      : {
          mainAgent: {
            state,
            ...(outcome === undefined ? {} : { outcome }),
            stateStartedAt: receivedAt
          }
        })
  }
}
