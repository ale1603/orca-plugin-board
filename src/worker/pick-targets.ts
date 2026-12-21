import type { PickSource, PickTargets } from '../shared/protocol'
import { listBots } from './bot-homes'
import type { HostPort } from './host-port'
import type { SystemPort } from './system-port'

type Lists = Pick<HostPort, 'workspaceList' | 'projectList' | 'agentsList'>

// `async` turns a call that throws before it returns into a rejection, so it fails alone too.
const read = async <T>(call: () => Promise<T>): Promise<T> => call()

// What the rule editor offers. Each list comes from its own host call and may fail alone: what
// could not be read is empty and named in `failed`, and the person can still type an id.
export async function pickTargets(
  host: Lists,
  log: (message: string) => void,
  readText: SystemPort['readText'] = () => Promise.reject(new Error('No file reads here.'))
): Promise<PickTargets> {
  const [workspaces, projects, agents] = await Promise.allSettled([
    read(() => host.workspaceList()),
    read(() => host.projectList()),
    // Only the focused workspace's agents: that is all `agents.list` answers without a workspace.
    read(() => host.agentsList())
  ])
  const failed: PickSource[] = []
  const check = (what: PickSource, result: PromiseSettledResult<unknown>) => {
    if (result.status === 'rejected') {
      const reason: unknown = result.reason
      log(`Could not list ${what}: ${reason instanceof Error ? reason.message : String(reason)}`)
      failed.push(what)
    }
  }
  check('workspaces', workspaces)
  check('projects', projects)
  check('agents', agents)

  const listed = workspaces.status === 'fulfilled' ? workspaces.value.workspaces : []
  return {
    workspaces: listed.map(({ id, name, projectId, hostId }) => ({ id, name, projectId, hostId })),
    bots: await listBots(listed, readText),
    // A folder cannot host a new workspace, a project with no host cannot be named to Orca, and
    // a project the person hid is not one they want offered.
    projects:
      projects.status === 'fulfilled'
        ? projects.value.projects.flatMap((project) =>
            project.kind === 'git' && project.hostId !== null && !project.hidden
              ? [{ id: project.id, name: project.name, hostId: project.hostId }]
              : []
          )
        : [],
    agents:
      agents.status === 'fulfilled'
        ? [
            ...new Set(agents.value.flatMap((entry) => (entry.agent === null ? [] : [entry.agent])))
          ].sort()
        : [],
    failed
  }
}
