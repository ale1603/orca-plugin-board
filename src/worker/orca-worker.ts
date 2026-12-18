import type { StoragePort } from './storage-port'

// The part of Orca's worker API the plugin uses, typed by hand: Orca's own typings are not vendored.
type AgentState = 'working' | 'blocked' | 'waiting' | 'done'

// Payloads as in the host API reference, "Events". `workspaceId` is Orca's raw id; `workspaceListId`
// is the id `workspace.list` and `workspace.create` give, so that is the one runs are matched by.
export type AgentStatusEvent = {
  workspaceId: string | null
  workspaceListId?: string
  paneKey: string
  terminalId?: string
  title?: string
  state: AgentState
  receivedAt: number
  mainAgent?: {
    state: AgentState
    outcome?: 'success' | 'failure' | 'cancellation' | 'superseded' | 'interruption' | 'unconfirmed'
    stateStartedAt: number
  }
  sessionId?: string
}

export type WorkspaceRemovedEvent = {
  workspaceId: string
  workspaceListId?: string
  kind: 'worktree' | 'folder'
  path: string
}

export type HostEvents = {
  'agent.status.changed': AgentStatusEvent
  'workspace.removed': WorkspaceRemovedEvent
}

export type OrcaWorker = {
  log(message: string): void
  // `signal` aborts the call: Orca then rejects it with `cancelled`.
  host: {
    call(method: string, params?: unknown, options?: { signal?: AbortSignal }): Promise<unknown>
  }
  // The plugin's own JSON store (`storage:own`), the same one the panel sees.
  storage: StoragePort
  panels: {
    // Answers a panel's `plugin.request(name, input)`. A thrown error's `code` reaches the panel,
    // and so does its message, so it must be one a person can read.
    handle(name: string, handler: (input: unknown) => unknown): { dispose(): void }
    // Fire and forget, to every open panel: at most 256 KiB, 200 per 10 seconds.
    post(event: string, payload: unknown): void
  }
  events: {
    on<E extends keyof HostEvents>(
      event: E,
      handler: (payload: HostEvents[E]) => void
    ): { dispose(): void }
  }
}
