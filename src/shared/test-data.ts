import type { Ctx } from './context'
import { applyCommand } from './commands'
import { launchKey } from './queue'
import type { BoardData, Card, Column, Rule, Run } from './types'

// Ids from `testContext` (`id-1`, `id-2`, ...) follow the same pattern as real ones.
export function testContext(now = 1_000): Ctx {
  let count = 0
  return {
    now,
    newId: () => {
      count += 1
      return `id-${count}`
    }
  }
}

export const rule = (overrides: Partial<Rule> = {}): Rule => ({
  id: 'rule-review',
  name: 'Review',
  enabled: true,
  agent: 'claude',
  prompt: 'Review the card and list risks',
  target: { mode: 'existing', workspaceId: 'ws-main' },
  ...overrides
})

export const card = (overrides: Partial<Card> = {}): Card => ({
  id: 'card-notes',
  title: 'Write the release notes',
  columnId: 'col-todo',
  moveSeq: 1,
  createdAt: 1,
  updatedAt: 1,
  ...overrides
})

// `key` follows the other fields unless given.
export function run(overrides: Partial<Run> = {}): Run {
  const parts: Omit<Run, 'key'> = {
    id: 'run-1',
    cardId: 'card-notes',
    columnId: 'col-review',
    ruleId: 'rule-review',
    attempt: 0,
    moveSeq: 1,
    state: 'queued',
    createdAt: 1,
    updatedAt: 1,
    ...overrides
  }
  return { ...parts, key: overrides.key ?? launchKey(parts) }
}

// Four columns. Only Review has rules: two enabled (one existing workspace, one new workspace
// per run) and one disabled. Cards: two in Todo, one in Doing. No runs.
export function board(overrides: Partial<BoardData> = {}): BoardData {
  const columns: Column[] = [
    { id: 'col-todo', name: 'Todo', rules: [] },
    { id: 'col-doing', name: 'Doing', rules: [] },
    {
      id: 'col-review',
      name: 'Review',
      rules: [
        rule(),
        rule({
          id: 'rule-risks',
          name: 'Risks',
          agent: 'codex',
          prompt: 'List the security risks',
          target: { mode: 'new', projectId: 'proj-app', nameTemplate: 'review-{title}' }
        }),
        rule({ id: 'rule-draft', name: 'Draft', enabled: false, prompt: 'Draft a changelog entry' })
      ]
    },
    { id: 'col-done', name: 'Done', rules: [] }
  ]
  return {
    version: 1,
    revision: 1,
    columns,
    cards: [
      card(),
      card({ id: 'card-login', title: 'Fix the flaky login test' }),
      card({ id: 'card-guide', title: 'Update the install guide', columnId: 'col-doing' })
    ],
    runs: [],
    ...overrides
  }
}

export const withRules = (data: BoardData, columnId: string, rules: Rule[]): BoardData => ({
  ...data,
  columns: data.columns.map((column) => (column.id === columnId ? { ...column, rules } : column))
})

export const idsIn = (data: BoardData, columnId: string): string[] =>
  data.cards.filter((entry) => entry.columnId === columnId).map((entry) => entry.id)

export function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    Object.values(value).forEach(deepFreeze)
    Object.freeze(value)
  }
  return value
}

export function applied(data: BoardData, command: unknown, ctx: Ctx = testContext()) {
  const result = applyCommand(data, command, ctx)
  if (!result.ok) {
    throw new Error(`Refused: ${result.error}`)
  }
  return result
}

export function refused(data: BoardData, command: unknown): string {
  const result = applyCommand(data, command, testContext())
  if (result.ok) {
    throw new Error('Expected the command to be refused.')
  }
  return result.error
}
