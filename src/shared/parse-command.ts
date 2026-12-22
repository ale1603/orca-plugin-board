import type { BoardCommand } from './command-types'
import { refuse } from './context'
import { t } from './i18n'
import {
  agentId,
  entityId,
  externalId,
  flag,
  multiLine,
  oneLine,
  onlyKeys,
  optional,
  position,
  record
} from './fields'
import { LIMITS } from './limits'
import type { RuleTarget } from './types'

const NAME_TEMPLATE_MAX = 200
// `{title}` is the only placeholder; anything else in braces would end up in a workspace name.
const OTHER_PLACEHOLDER = /\{(?!title\})[^}]*\}/

const columnId = (value: unknown): string => entityId(value, t('subject.column'))
const cardId = (value: unknown): string => entityId(value, t('subject.card'))
const ruleId = (value: unknown): string => entityId(value, t('subject.rule'))
const cardTitle = (value: unknown): string => oneLine(value, t('subject.cardTitle'), LIMITS.title)
const columnName = (value: unknown): string =>
  oneLine(value, t('subject.columnName'), LIMITS.columnName)
// The rule fields are exported so the panel's rule form checks them as the worker will.
export const ruleName = (value: unknown): string =>
  oneLine(value, t('subject.ruleName'), LIMITS.ruleName)
export const agent = (value: unknown): string => agentId(value, t('subject.agent'))
export const prompt = (value: unknown): string =>
  multiLine(value, t('subject.prompt'), LIMITS.prompt)
const enabled = (value: unknown): boolean => flag(value, t('subject.enabled'))

export function nameTemplate(value: unknown): string | undefined {
  if (value === undefined || value === '') {
    return undefined
  }
  const template = oneLine(value, t('subject.nameTemplate'), NAME_TEMPLATE_MAX)
  return OTHER_PLACEHOLDER.test(template) ? refuse(t('template.onlyTitle')) : template
}

export const workspaceId = (value: unknown): string => externalId(value, t('subject.workspace'))
export const projectId = (value: unknown): string => externalId(value, t('subject.project'))
export const hostId = (value: unknown): string => externalId(value, t('subject.host'))

export function ruleTarget(value: unknown): RuleTarget {
  const raw = record(value, t('subject.ruleTarget'))
  if (raw.mode === 'existing') {
    onlyKeys(raw, ['mode', 'workspaceId'])
    return { mode: 'existing', workspaceId: workspaceId(raw.workspaceId) }
  }
  if (raw.mode === 'new') {
    onlyKeys(raw, ['mode', 'projectId', 'hostId', 'nameTemplate'])
    const template = nameTemplate(raw.nameTemplate)
    const host = optional(raw.hostId, hostId)
    return {
      mode: 'new',
      projectId: projectId(raw.projectId),
      ...(host === undefined ? {} : { hostId: host }),
      ...(template === undefined ? {} : { nameTemplate: template })
    }
  }
  return refuse(t('target.mustBe'))
}

// Turns raw input into a command whose text is trimmed and within limits. What depends on the
// board (an id that exists, a name that is free) is checked when the command is applied.
export function parseCommand(input: unknown): BoardCommand {
  const raw = record(input, t('subject.command'))
  switch (raw.type) {
    case 'card.add':
      onlyKeys(raw, ['type', 'columnId', 'title'])
      return {
        type: 'card.add',
        columnId: columnId(raw.columnId),
        title: cardTitle(raw.title)
      }
    case 'card.rename':
      onlyKeys(raw, ['type', 'cardId', 'title'])
      return {
        type: 'card.rename',
        cardId: cardId(raw.cardId),
        title: cardTitle(raw.title)
      }
    case 'card.move':
      onlyKeys(raw, ['type', 'cardId', 'toColumnId', 'toIndex'])
      return {
        type: 'card.move',
        cardId: cardId(raw.cardId),
        toColumnId: columnId(raw.toColumnId),
        toIndex: position(raw.toIndex)
      }
    case 'card.delete':
      onlyKeys(raw, ['type', 'cardId'])
      return { type: 'card.delete', cardId: cardId(raw.cardId) }
    case 'column.add':
      onlyKeys(raw, ['type', 'name'])
      return { type: 'column.add', name: columnName(raw.name) }
    case 'column.rename':
      onlyKeys(raw, ['type', 'columnId', 'name'])
      return {
        type: 'column.rename',
        columnId: columnId(raw.columnId),
        name: columnName(raw.name)
      }
    case 'column.move':
      onlyKeys(raw, ['type', 'columnId', 'toIndex'])
      return {
        type: 'column.move',
        columnId: columnId(raw.columnId),
        toIndex: position(raw.toIndex)
      }
    case 'column.delete':
      onlyKeys(raw, ['type', 'columnId', 'moveCardsTo'])
      return {
        type: 'column.delete',
        columnId: columnId(raw.columnId),
        moveCardsTo: optional(raw.moveCardsTo, columnId)
      }
    case 'rule.add':
      onlyKeys(raw, ['type', 'columnId', 'name', 'agent', 'prompt', 'target', 'enabled'])
      return {
        type: 'rule.add',
        columnId: columnId(raw.columnId),
        name: ruleName(raw.name),
        agent: agent(raw.agent),
        prompt: prompt(raw.prompt),
        target: ruleTarget(raw.target),
        enabled: optional(raw.enabled, enabled)
      }
    case 'rule.update':
      onlyKeys(raw, ['type', 'ruleId', 'name', 'agent', 'prompt', 'target', 'enabled'])
      return {
        type: 'rule.update',
        ruleId: ruleId(raw.ruleId),
        name: optional(raw.name, ruleName),
        agent: optional(raw.agent, agent),
        prompt: optional(raw.prompt, prompt),
        target: optional(raw.target, ruleTarget),
        enabled: optional(raw.enabled, enabled)
      }
    case 'rule.delete':
      onlyKeys(raw, ['type', 'ruleId'])
      return { type: 'rule.delete', ruleId: ruleId(raw.ruleId) }
    case 'run.retry':
      onlyKeys(raw, ['type', 'runId'])
      return { type: 'run.retry', runId: entityId(raw.runId, t('subject.run')) }
    case 'run.dismiss':
      onlyKeys(raw, ['type', 'runId'])
      return { type: 'run.dismiss', runId: entityId(raw.runId, t('subject.run')) }
    default:
      return refuse(t('command.unknown'))
  }
}
