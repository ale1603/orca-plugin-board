import type { GitlabHit } from './gitlab'
import type { BoardData } from './types'

// The panel <-> worker contract. Type-only apart from the size limit: the panel and the worker
// both read it, and nothing here may import a host or DOM module.

// A request's input, as JSON, is at most this many bytes (the host's own limit for a panel
// request); the worker refuses a larger one before it looks at the shape.
export const MAX_INPUT_BYTES = 64 * 1024

// A random id the worker makes each time it starts. The revision only grows within one epoch (a
// board recovered from damage, or storage cleared, starts again lower), so the panel compares
// revisions only between answers of the same epoch.
type Epoch = { epoch: string }

export type LoadReply = Epoch & {
  data: BoardData
  readOnly: boolean
  // The saved board is from a newer version of the plugin: `data` is an empty board that is not
  // to be shown, and nothing is written. The notice says to update the plugin.
  newerVersion: boolean
  // Readable lines for the person: a damaged board that was replaced, runs that were dropped, why
  // the board is read-only. A board that could not be read at all is no reply: the request
  // fails with the reason, and a later load tries again.
  notices: string[]
}

export type CommandRequest = {
  // A board command (`BoardCommand`); the worker parses it and refuses what it does not accept.
  // It is applied to the board as it is when the command arrives. The panel must not send one
  // again on its own: a command that timed out may have been applied.
  command: unknown
}

// `data` is the board after the command, or the current one when it was refused.
export type CommandReply = Epoch &
  ({ ok: true; data: BoardData } | { ok: false; error: string; data: BoardData })

export type PickSource = 'workspaces' | 'projects' | 'agents'

export type PickTargets = {
  workspaces: { id: string; name: string; projectId: string | null; hostId: string | null }[]
  // Git projects only (a folder cannot host a new workspace), each with the host that lists it.
  projects: { id: string; name: string; hostId: string }[]
  // Agent ids Orca lists in the focused workspace, to suggest in the rule editor; any id can
  // still be typed.
  agents: string[]
  // Orca bots: their home workspace (where a rule runs the bot) and the agent their `bot.json`
  // names, when it says one.
  bots: { name: string; workspaceId: string; agent: string | null }[]
  // The lists Orca could not give (each is empty then), so the editor can tell "could not list"
  // from "lists none".
  failed: PickSource[]
}

export type BoardRequests = {
  // `locale`: Orca's interface language, so the worker's own texts (refusals, a new board's column
  // names) come in it. Without it they are in English.
  'board.load': { input: { locale: string } | undefined; output: LoadReply }
  'board.command': { input: CommandRequest; output: CommandReply }
  'board.description.get': { input: { cardId: string }; output: { text: string } }
  // `session` is a random id the page makes when it loads and `seq` counts its saves of this
  // card, so a save that arrives after a newer one of the same page is ignored (`applied: false`).
  // A save from another page is never ignored on account of this page's counts.
  'board.description.set': {
    input: { cardId: string; text: string; session: string; seq: number }
    output: { ok: true; applied: boolean } | { ok: false; error: string }
  }
  'board.pickTargets': { input: undefined; output: PickTargets }
  // The person dismissed this notice: later loads leave it out. A read-only reason stays.
  'board.notices.dismiss': { input: { notice: string }; output: null }
  // Shows the agent of a run in Orca (its terminal, else its workspace). It fails with a
  // sentence for the person when the run has none or Orca cannot show it.
  'board.run.open': { input: { runId: string }; output: null }
  // The host of the last GitLab search that worked, to open the import dialog with.
  'board.gitlab.settings': { input: undefined; output: { host: string } }
  // Open issues through the GitLab CLI: the person's own (`mine`), or a text, or a pasted issue
  // address. At most 20 come back; the panel never sees their text.
  'board.gitlab.search': {
    input: { host: string; query: string; mine: boolean }
    output: { items: GitlabHit[]; truncated: boolean }
  }
  // Adds a card for each issue of the last search, by address, at the foot of a column. The cards
  // start no rules. `notice` says what could not be saved with them.
  'board.gitlab.import': {
    input: { columnId: string; urls: string[] }
    output: { added: number; skipped: number; notice: string | null }
  }
}

export type BoardPushes = {
  // Posted to every open panel after the worker persisted a change to the board.
  'board.changed': Epoch & { revision: number }
}

// Orca's author typings declare the same two names for `plugin.request` and `plugin.on`.
declare module 'orca' {
  // oxlint-disable-next-line typescript/consistent-type-definitions -- declaration merging needs an interface
  interface PluginRequests extends BoardRequests {}
  // oxlint-disable-next-line typescript/consistent-type-definitions -- declaration merging needs an interface
  interface PluginPanelEvents extends BoardPushes {}
}
