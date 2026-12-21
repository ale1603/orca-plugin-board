import { agentId } from '../shared/fields'
import type { PickTargets } from '../shared/protocol'
import type { WorkspaceInfo } from './host-port'
import type { SystemPort } from './system-port'

const MAX_BOTS = 50

// A bot's home is a folder workspace Orca keeps under `.orca/bots/<name>`.
const BOT_HOME = /[\\/]\.orca[\\/]bots[\\/][^\\/]+$/

// The agent a bot's `bot.json` names, if the file is there and says one.
async function botAgent(home: string, readText: SystemPort['readText']): Promise<string | null> {
  try {
    const parsed: unknown = JSON.parse(await readText(`${home}/bot.json`))
    const agent =
      typeof parsed === 'object' && parsed !== null ? Reflect.get(parsed, 'agent') : null
    return typeof agent === 'string' ? agentId(agent, 'The agent') : null
  } catch {
    return null
  }
}

// The Orca bots among the workspaces Orca lists, for the rule editor: running a rule in a bot's
// home workspace starts the agent there, where the bot's own files tell it who it is. Only the
// path of a workspace Orca listed is read, and only its `bot.json`.
export async function listBots(
  workspaces: readonly WorkspaceInfo[],
  readText: SystemPort['readText']
): Promise<PickTargets['bots']> {
  const homes = workspaces
    .flatMap((workspace) =>
      workspace.path !== undefined && BOT_HOME.test(workspace.path)
        ? [{ name: workspace.name, id: workspace.id, path: workspace.path }]
        : []
    )
    .slice(0, MAX_BOTS)
  return Promise.all(
    homes.map(async (home) => ({
      name: home.name,
      workspaceId: home.id,
      agent: await botAgent(home.path, readText)
    }))
  )
}
