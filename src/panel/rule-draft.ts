import type { BoardCommand } from '../shared/commands'
import { Refusal } from '../shared/context'
import {
  agent,
  hostId,
  nameTemplate,
  projectId,
  prompt,
  ruleName,
  workspaceId
} from '../shared/parse-command'
import { t } from '../shared/i18n'
import type { PickTargets } from '../shared/protocol'
import type { Rule, RuleTarget } from '../shared/types'

// The rule form as typed. `hostId` comes with the project picked from Orca's list, or is typed
// when the list could not be read.
export type RuleDraft = {
  name: string
  enabled: boolean
  agent: string
  prompt: string
  mode: RuleTarget['mode']
  workspaceId: string
  projectId: string
  hostId: string
  nameTemplate: string
}

export type DraftField =
  | 'name'
  | 'agent'
  | 'prompt'
  | 'workspaceId'
  | 'projectId'
  | 'hostId'
  | 'nameTemplate'

// In the order the form shows them: the first one with a problem gets the focus.
export const DRAFT_FIELDS: readonly DraftField[] = [
  'name',
  'agent',
  'prompt',
  'workspaceId',
  'projectId',
  'hostId',
  'nameTemplate'
]

export const EMPTY_DRAFT: RuleDraft = {
  name: '',
  enabled: true,
  agent: '',
  prompt: '',
  mode: 'existing',
  workspaceId: '',
  projectId: '',
  hostId: '',
  nameTemplate: ''
}

export function draftOf(rule: Rule): RuleDraft {
  const { target } = rule
  const base = {
    ...EMPTY_DRAFT,
    name: rule.name,
    enabled: rule.enabled,
    agent: rule.agent,
    prompt: rule.prompt
  }
  if (target.mode === 'existing') {
    return { ...base, workspaceId: target.workspaceId }
  }
  return {
    ...base,
    mode: 'new',
    projectId: target.projectId,
    hostId: target.hostId ?? '',
    nameTemplate: target.nameTemplate ?? ''
  }
}

// Whether two versions of a rule differ in what the form edits: its on/off switch is the list's,
// so a switch flipped meanwhile does not make a kept draft stale.
const edited = (rule: Rule): string => JSON.stringify({ ...draftOf(rule), enabled: true })
export const sameEdit = (a: Rule, b: Rule): boolean => edited(a) === edited(b)

// Blank optional fields are left out: the worker refuses an empty host or template.
export function targetOf(draft: RuleDraft): RuleTarget {
  if (draft.mode === 'existing') {
    return { mode: 'existing', workspaceId: draft.workspaceId }
  }
  return {
    mode: 'new',
    projectId: draft.projectId,
    ...(draft.hostId.trim() ? { hostId: draft.hostId } : {}),
    ...(draft.nameTemplate.trim() ? { nameTemplate: draft.nameTemplate } : {})
  }
}

function problem(parse: () => unknown): string | undefined {
  try {
    parse()
    return undefined
  } catch (error) {
    if (error instanceof Refusal) {
      return error.message
    }
    throw error
  }
}

// What the worker would refuse in each field, in its own words. Only the fields of the target
// mode chosen count.
export function draftProblems(draft: RuleDraft): Partial<Record<DraftField, string>> {
  const target = targetOf(draft)
  const common = {
    name: problem(() => ruleName(draft.name)),
    agent: problem(() => agent(draft.agent)),
    prompt: problem(() => prompt(draft.prompt))
  }
  if (target.mode === 'existing') {
    return { ...common, workspaceId: problem(() => workspaceId(target.workspaceId)) }
  }
  return {
    ...common,
    projectId: problem(() => projectId(target.projectId)),
    hostId: problem(() => target.hostId === undefined || hostId(target.hostId)),
    nameTemplate: problem(() => nameTemplate(target.nameTemplate))
  }
}

export const firstProblem = (
  problems: Partial<Record<DraftField, string>>
): DraftField | undefined => DRAFT_FIELDS.find((field) => problems[field] !== undefined)

// `rule.add` for a new rule; `rule.update` for `ruleId`, whose on/off switch is the list's.
export function ruleCommand(draft: RuleDraft, columnId: string, ruleId?: string): BoardCommand {
  const fields = {
    name: draft.name,
    agent: draft.agent,
    prompt: draft.prompt,
    target: targetOf(draft)
  }
  return ruleId === undefined
    ? { type: 'rule.add', columnId, ...fields, enabled: draft.enabled }
    : { type: 'rule.update', ruleId, ...fields }
}

type Bot = PickTargets['bots'][number]

// A rule runs a bot by starting the bot's agent in the bot's home workspace, where its own files
// tell it who it is: picking a bot fills those two fields.
export const botPatch = (bot: Bot): Partial<RuleDraft> => ({
  mode: 'existing',
  workspaceId: bot.workspaceId,
  ...(bot.agent === null ? {} : { agent: bot.agent })
})

// The bot a draft runs, when its workspace is a bot's home.
export const botOf = (draft: RuleDraft, lists: PickTargets | undefined): Bot | undefined =>
  draft.mode === 'existing' && draft.workspaceId !== ''
    ? lists?.bots.find((bot) => bot.workspaceId === draft.workspaceId)
    : undefined

// The project picker's value: a project id is unique only together with its host.
export const projectKey = (id: string, host: string): string => JSON.stringify([host, id])

// Where a rule runs, by the names Orca lists when it could list them, else by id.
export function targetText(target: RuleTarget, lists: PickTargets | undefined): string {
  if (target.mode === 'existing') {
    const bot = lists?.bots.find((entry) => entry.workspaceId === target.workspaceId)
    if (bot) {
      return t('target.bot', { name: bot.name })
    }
    const found = lists?.workspaces.find((entry) => entry.id === target.workspaceId)
    return t('target.workspace', { name: found?.name ?? target.workspaceId })
  }
  const found = lists?.projects.find(
    (entry) =>
      entry.id === target.projectId &&
      (target.hostId === undefined || entry.hostId === target.hostId)
  )
  return t('target.project', { name: found?.name ?? target.projectId })
}
