import type { Run } from '../shared/types'
import type { HostPort } from './host-port'
import type { HostSnapshot } from './run-tracker'
import { isLive } from './run-update'

type Lists = Pick<HostPort, 'workspaceList' | 'agentsList'>

// Orca's `agents.list` answers at most this many rows, newest first, and does not say when it cut
// the list (PLUGIN_AGENT_LIST_LIMIT in Orca): a full answer may leave out the run's own agent.
const AGENTS_LIST_CAP = 50

// Nothing known: no run counts as gone because of it.
const unknown = (): HostSnapshot => ({
  workspaceIds: null,
  terminalsByWorkspace: new Map(),
  terminalStates: new Map()
})

const attempt = async <T>(call: () => Promise<T>): Promise<T | null> => {
  try {
    return await call()
  } catch {
    return null
  }
}

async function readLive(
  host: Lists,
  live: readonly Run[],
  signal: AbortSignal
): Promise<HostSnapshot> {
  const list = await attempt(() => host.workspaceList({ signal }))
  const workspaceIds =
    list && !list.truncated ? new Set(list.workspaces.map((row) => row.id)) : null
  const terminalsByWorkspace = new Map<string, Set<string>>()
  const terminalStates = new Map<string, string>()

  // `agents.list` is per workspace: ask only about those that hold a run with a terminal.
  const asked = new Set(
    live.flatMap((run) =>
      run.terminalId !== undefined &&
      run.workspaceId !== undefined &&
      (workspaceIds?.has(run.workspaceId) ?? true)
        ? [run.workspaceId]
        : []
    )
  )
  for (const workspaceId of asked) {
    if (signal.aborted) {
      break
    }
    const agents = await attempt(() => host.agentsList({ workspaceId }, { signal }))
    // An agent Orca cannot tie to a terminal may be the run's own: the set is then incomplete.
    if (
      agents &&
      agents.length < AGENTS_LIST_CAP &&
      agents.every((agent) => agent.terminalId !== null)
    ) {
      const ids = new Set<string>()
      for (const agent of agents) {
        if (agent.terminalId !== null) {
          ids.add(agent.terminalId)
          terminalStates.set(agent.terminalId, agent.state)
        }
      }
      terminalsByWorkspace.set(workspaceId, ids)
    }
  }
  return { workspaceIds, terminalsByWorkspace, terminalStates }
}

// What Orca lists for the live runs, for `reconcile`. Whatever cannot be read stays out of the
// snapshot, so it never counts as gone: a failed or incomplete read leaves runs alone. The whole
// read gets `timeoutMs`; past it the calls are aborted and nothing is known.
export async function readSnapshot(
  host: Lists,
  runs: readonly Run[],
  timeoutMs: number
): Promise<HostSnapshot> {
  const live = runs.filter(isLive)
  if (live.length === 0) {
    return unknown()
  }
  const controller = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<HostSnapshot>((resolve) => {
    timer = setTimeout(() => {
      controller.abort()
      resolve(unknown())
    }, timeoutMs)
  })
  try {
    return await Promise.race([readLive(host, live, controller.signal), late])
  } finally {
    clearTimeout(timer)
  }
}
