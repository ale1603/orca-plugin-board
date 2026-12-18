import type { Cmd } from './command-types'
import { refuse, type Applied, type Ctx } from './context'
import { LIMITS } from './limits'
import { findColumn, findRule } from './lookup'
import { dropQueuedRuns } from './queue'
import type { BoardData, Column, Rule } from './types'

function checkNameFree(column: Column, name: string, exceptId?: string): void {
  const taken = column.rules.some(
    (rule) => rule.id !== exceptId && rule.name.toLowerCase() === name.toLowerCase()
  )
  if (taken) {
    refuse('This column already has a rule with that name.')
  }
}

const replaceColumn = (data: BoardData, column: Column): BoardData => ({
  ...data,
  columns: data.columns.map((entry) => (entry.id === column.id ? column : entry))
})

export function addRule(data: BoardData, command: Cmd<'rule.add'>, ctx: Ctx): Applied {
  const column = findColumn(data, command.columnId)
  if (column.rules.length >= LIMITS.rulesPerColumn) {
    refuse(`A column holds at most ${LIMITS.rulesPerColumn} rules.`)
  }
  checkNameFree(column, command.name)
  const rule: Rule = {
    id: ctx.newId(),
    name: command.name,
    enabled: command.enabled ?? true,
    agent: command.agent,
    prompt: command.prompt,
    target: command.target
  }
  return { data: replaceColumn(data, { ...column, rules: [...column.rules, rule] }), queued: [] }
}

// Queued runs keep their rule id and are not touched: the launcher reads the rule as it is when
// the run starts.
export function updateRule(data: BoardData, command: Cmd<'rule.update'>): Applied {
  const { column, rule } = findRule(data, command.ruleId)
  const changes = [command.name, command.agent, command.prompt, command.target, command.enabled]
  if (changes.every((value) => value === undefined)) {
    refuse('There is nothing to update.')
  }
  if (command.name !== undefined) {
    checkNameFree(column, command.name, rule.id)
  }
  const updated: Rule = {
    ...rule,
    name: command.name ?? rule.name,
    agent: command.agent ?? rule.agent,
    prompt: command.prompt ?? rule.prompt,
    target: command.target ?? rule.target,
    enabled: command.enabled ?? rule.enabled
  }
  const rules = column.rules.map((entry) => (entry.id === rule.id ? updated : entry))
  return { data: replaceColumn(data, { ...column, rules }), queued: [] }
}

export function deleteRule(data: BoardData, command: Cmd<'rule.delete'>): Applied {
  const { column } = findRule(data, command.ruleId)
  const rules = column.rules.filter((rule) => rule.id !== command.ruleId)
  const next = replaceColumn(data, { ...column, rules })
  return { data: dropQueuedRuns(next, (run) => run.ruleId === command.ruleId), queued: [] }
}
