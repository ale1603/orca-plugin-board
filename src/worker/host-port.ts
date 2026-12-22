import type { OrcaWorker } from './orca-worker'

// The longest prompt `agent.launch` and `workspace.create` accept (host limit, 4096 characters).
// Kept apart from `LIMITS.launchPromptCap` on purpose: the adapter refuses a longer one even if
// the cap is ever raised past what Orca takes.
export const HOST_PROMPT_MAX = 4096

const checkPrompt = (prompt: string): void => {
  if (prompt.length > HOST_PROMPT_MAX) {
    throw new HostError(
      'invalid_params',
      `The prompt has ${prompt.length} characters; Orca accepts at most ${HOST_PROMPT_MAX}.`
    )
  }
}

// Orca's error: its `code` is one of the host API's error codes (an unknown one counts as
// `action_failed`), or `invalid_reply` when a reply did not have the documented shape.
export class HostError extends Error {
  code: string
  retryAfterMs: number | undefined

  constructor(code: string, message: string, retryAfterMs?: number) {
    super(message)
    this.code = code
    this.retryAfterMs = retryAfterMs
  }
}

export function toHostError(error: unknown): HostError {
  if (error instanceof HostError) {
    return error
  }
  if (typeof error !== 'object' || error === null) {
    return new HostError('action_failed', String(error))
  }
  const code = Reflect.get(error, 'code')
  const message = Reflect.get(error, 'message')
  const retryAfterMs = Reflect.get(error, 'retryAfterMs')
  return new HostError(
    typeof code === 'string' ? code : 'action_failed',
    typeof message === 'string' ? message : 'Orca gave no reason.',
    typeof retryAfterMs === 'number' ? retryAfterMs : undefined
  )
}

export type WorkspaceInfo = {
  id: string
  name: string
  projectId: string | null
  hostId: string | null
  // Where the workspace is on disk, when Orca says.
  path?: string
}
export type ProjectInfo = {
  id: string
  name: string
  kind: string
  hostId: string | null
  hidden: boolean
}
export type AgentInfo = { terminalId: string | null; agent: string | null; state: string }

// The host methods the plugin uses, with the params it sends.
export type HostPort = {
  agentLaunch(params: {
    workspaceId: string
    agent: string
    prompt: string
  }): Promise<{ terminalId: string }>
  workspaceCreate(params: {
    projectId: string
    hostId?: string
    name?: string
    agent: string
    prompt: string
  }): Promise<{ workspaceId: string }>
  // `truncated`: the list is incomplete, so a missing row proves nothing. The reads take a
  // `signal` to give up on.
  workspaceList(options?: CallOptions): Promise<{ workspaces: WorkspaceInfo[]; truncated: boolean }>
  projectList(options?: CallOptions): Promise<{ projects: ProjectInfo[]; truncated: boolean }>
  agentsList(params?: { workspaceId?: string }, options?: CallOptions): Promise<AgentInfo[]>
  // Shows a terminal (its workspace and its pane) or a workspace in Orca's window, as clicking it
  // does. `focused` is false when a newer request won or the window did not move to it.
  terminalFocus(params: { terminalId: string }): Promise<{ focused: boolean }>
  workspaceOpen(params: { workspaceId: string }): Promise<void>
}

export type CallOptions = { signal?: AbortSignal }

// The third argument of `host.call`: only there when there is a signal to give.
const withSignal = (options: CallOptions | undefined) =>
  options?.signal === undefined ? undefined : { signal: options.signal }

const malformed = (what: string): never => {
  throw new HostError('invalid_reply', `Orca's reply has no valid ${what}.`)
}

const record = (value: unknown, what: string): Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value))
    : malformed(what)

const text = (value: unknown, what: string): string =>
  typeof value === 'string' && value !== '' ? value : malformed(what)

// Names and host ids may be empty in Orca's schemas; the ids that identify something may not.
const label = (value: unknown, what: string): string =>
  typeof value === 'string' ? value : malformed(what)

const textOrNull = (value: unknown, what: string): string | null =>
  value === null || value === undefined ? null : label(value, what)

const items = (value: unknown, what: string): unknown[] =>
  Array.isArray(value) ? value : malformed(what)

async function ask(
  request: () => Promise<unknown>,
  method: string
): Promise<Record<string, unknown>> {
  try {
    return record(await request(), `${method} result`)
  } catch (error) {
    throw toHostError(error)
  }
}

// Each call names its method as a literal, which `orca plugin validate` reads to check the method
// exists in Orca and against `engines.orca`.
export function createHostPort(host: OrcaWorker['host']): HostPort {
  return {
    async agentLaunch({ workspaceId, agent, prompt }) {
      checkPrompt(prompt)
      const reply = await ask(
        () => host.call('agent.launch', { workspaceId, agent, prompt }),
        'agent.launch'
      )
      return { terminalId: text(reply.terminalId, 'terminalId') }
    },

    async workspaceCreate({ projectId, hostId, name, agent, prompt }) {
      checkPrompt(prompt)
      const reply = await ask(
        () =>
          host.call('workspace.create', {
            projectId,
            ...(hostId === undefined ? {} : { hostId }),
            ...(name === undefined ? {} : { name }),
            agent,
            prompt
          }),
        'workspace.create'
      )
      return { workspaceId: text(reply.workspaceId, 'workspaceId') }
    },

    async workspaceList(options) {
      const reply = await ask(
        () => host.call('workspace.list', {}, withSignal(options)),
        'workspace.list'
      )
      const workspaces = items(reply.workspaces, 'workspaces').map((entry) => {
        const row = record(entry, 'workspace')
        return {
          id: text(row.id, 'workspace id'),
          name: label(row.name, 'workspace name'),
          projectId: textOrNull(row.projectId, 'workspace projectId'),
          hostId: textOrNull(row.hostId, 'workspace hostId'),
          ...(typeof row.path === 'string' ? { path: row.path } : {})
        }
      })
      return { workspaces, truncated: reply.truncated !== false }
    },

    async projectList(options) {
      const reply = await ask(
        () => host.call('project.list', {}, withSignal(options)),
        'project.list'
      )
      const projects = items(reply.projects, 'projects').map((entry) => {
        const row = record(entry, 'project')
        return {
          id: text(row.id, 'project id'),
          name: label(row.name, 'project name'),
          kind: text(row.kind, 'project kind'),
          hostId: textOrNull(row.hostId, 'project hostId'),
          hidden: row.hidden === true
        }
      })
      return { projects, truncated: reply.truncated !== false }
    },

    async terminalFocus({ terminalId }) {
      const reply = await ask(() => host.call('terminal.focus', { terminalId }), 'terminal.focus')
      return { focused: reply.focused !== false }
    },

    async workspaceOpen({ workspaceId }) {
      await ask(() => host.call('workspace.open', { workspaceId }), 'workspace.open')
    },

    async agentsList(params, options) {
      const reply = await ask(
        () =>
          host.call(
            'agents.list',
            params?.workspaceId ? { workspaceId: params.workspaceId } : {},
            withSignal(options)
          ),
        'agents.list'
      )
      return items(reply.agents, 'agents').map((entry) => {
        const row = record(entry, 'agent')
        return {
          terminalId: textOrNull(row.terminalId, 'agent terminalId'),
          agent: textOrNull(row.agent, 'agent kind'),
          state: text(row.state, 'agent state')
        }
      })
    }
  }
}
