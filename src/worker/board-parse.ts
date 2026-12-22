import { Refusal, refuse } from '../shared/context'
import {
  agentId,
  entityId,
  externalId,
  flag,
  multiLine,
  oneLine,
  optional,
  record
} from '../shared/fields'
import { cardLink } from '../shared/card-link'
import { inEnglish } from '../shared/i18n'
import { cut } from '../shared/launch-text'
import { LIMITS } from '../shared/limits'
import { ruleTarget } from '../shared/parse-command'
import { launchKey } from '../shared/queue'
import type { BoardData, Card, Column, Rule, Run, RunState } from '../shared/types'
import { CURRENT_VERSION } from './board-migrate'

export type ParsedBoard =
  | { ok: true; data: BoardData; droppedRuns: number }
  | { ok: false; error: string }

const RUN_STATES: Record<RunState, true> = {
  queued: true,
  launching: true,
  running: true,
  'needs-you': true,
  done: true,
  failed: true,
  unknown: true,
  dismissed: true
}

const isRunState = (value: unknown): value is RunState =>
  typeof value === 'string' && Object.hasOwn(RUN_STATES, value)

// Says where in the board a problem is, so the reason shown to the person can be acted on.
function at<T>(path: string, parse: () => T): T {
  try {
    return parse()
  } catch (error) {
    throw error instanceof Refusal ? new Refusal(`${path}: ${error.message}`) : error
  }
}

// Stored data has exactly the shape of its version; anything else is damage. A field set to
// undefined is absent once the board went through JSON, so it does not count.
function exactKeys(raw: Record<string, unknown>, keys: readonly string[]): void {
  const extra = Object.keys(raw).find((key) => raw[key] !== undefined && !keys.includes(key))
  if (extra !== undefined) {
    refuse(`Unknown field "${extra}".`)
  }
}

const whole = (value: unknown, what: string): number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
    ? value
    : refuse(`${what} must be a whole number, zero or more.`)

function list(value: unknown, what: string, max = Infinity): unknown[] {
  if (!Array.isArray(value)) {
    return refuse(`The ${what} must be a list.`)
  }
  return value.length > max ? refuse(`There are too many ${what} (at most ${max}).`) : value
}

function unique(ids: readonly string[], what: string): void {
  if (new Set(ids).size !== ids.length) {
    refuse(`Two of the ${what} share an id.`)
  }
}

function parseRule(value: unknown): Rule {
  const raw = record(value, 'The rule')
  exactKeys(raw, ['id', 'name', 'enabled', 'agent', 'prompt', 'target'])
  return {
    id: entityId(raw.id, 'The rule'),
    name: oneLine(raw.name, 'The rule name', LIMITS.ruleName),
    enabled: flag(raw.enabled, 'The enabled setting'),
    agent: agentId(raw.agent, 'The agent'),
    prompt: multiLine(raw.prompt, 'The prompt', LIMITS.prompt),
    target: ruleTarget(raw.target)
  }
}

function parseColumn(value: unknown): Column {
  const raw = record(value, 'The column')
  exactKeys(raw, ['id', 'name', 'rules'])
  return {
    id: entityId(raw.id, 'The column'),
    name: oneLine(raw.name, 'The column name', LIMITS.columnName),
    rules: list(raw.rules, 'rules', LIMITS.rulesPerColumn).map((rule, index) =>
      at(`rules[${index}]`, () => parseRule(rule))
    )
  }
}

function parseCard(value: unknown, columnIds: ReadonlySet<string>): Card {
  const raw = record(value, 'The card')
  exactKeys(raw, ['id', 'title', 'link', 'columnId', 'moveSeq', 'createdAt', 'updatedAt'])
  const columnId = entityId(raw.columnId, 'The card column')
  if (!columnIds.has(columnId)) {
    refuse('The card is in a column that does not exist.')
  }
  return {
    id: entityId(raw.id, 'The card'),
    title: oneLine(raw.title, 'The card title', LIMITS.title),
    ...(raw.link === undefined ? {} : { link: cardLink(raw.link) }),
    columnId,
    moveSeq: whole(raw.moveSeq, 'The move number'),
    createdAt: whole(raw.createdAt, 'The creation time'),
    updatedAt: whole(raw.updatedAt, 'The update time')
  }
}

function parseRun(value: unknown): Run {
  const raw = record(value, 'The run')
  exactKeys(raw, [
    'id',
    'key',
    'cardId',
    'columnId',
    'ruleId',
    'attempt',
    'moveSeq',
    'state',
    'terminalId',
    'workspaceId',
    'reported',
    'message',
    'createdAt',
    'updatedAt'
  ])
  const parts = {
    cardId: entityId(raw.cardId, 'The run card'),
    columnId: entityId(raw.columnId, 'The run column'),
    ruleId: entityId(raw.ruleId, 'The run rule'),
    moveSeq: whole(raw.moveSeq, 'The move number'),
    attempt: whole(raw.attempt, 'The attempt number')
  }
  const key = launchKey(parts)
  if (raw.key !== key) {
    refuse('The run key does not match the run.')
  }
  const state = raw.state
  const terminalId = optional(raw.terminalId, (id) => externalId(id, 'The terminal'))
  const workspaceId = optional(raw.workspaceId, (id) => externalId(id, 'The workspace'))
  const reported = optional<true>(raw.reported, (mark) =>
    mark === true ? mark : refuse('The reported mark must be true.')
  )
  // A message comes from the host or the launcher; longer text is clipped, not a reason to call
  // the whole board damaged.
  const message = optional(raw.message, (text) =>
    typeof text === 'string'
      ? cut(text, LIMITS.runMessage)
      : refuse('The run message must be text.')
  )
  return {
    id: entityId(raw.id, 'The run'),
    key,
    ...parts,
    state: isRunState(state) ? state : refuse('The run state is not known.'),
    ...(terminalId !== undefined && { terminalId }),
    ...(workspaceId !== undefined && { workspaceId }),
    ...(reported !== undefined && { reported }),
    ...(message !== undefined && { message }),
    createdAt: whole(raw.createdAt, 'The creation time'),
    updatedAt: whole(raw.updatedAt, 'The update time')
  }
}

function parse(value: unknown): { data: BoardData; droppedRuns: number } {
  const raw = record(value, 'The board')
  exactKeys(raw, ['version', 'revision', 'columns', 'cards', 'runs'])
  if (raw.version !== CURRENT_VERSION) {
    refuse('The board has a version this plugin does not read.')
  }
  const columns = list(raw.columns, 'columns', LIMITS.columns).map((column, index) =>
    at(`columns[${index}]`, () => parseColumn(column))
  )
  if (columns.length === 0) {
    refuse('The board has no columns.')
  }
  unique(
    columns.map((column) => column.id),
    'columns'
  )
  unique(
    columns.flatMap((column) => column.rules.map((rule) => rule.id)),
    'rules'
  )
  const columnIds = new Set(columns.map((column) => column.id))
  const cards = list(raw.cards, 'cards', LIMITS.cards).map((card, index) =>
    at(`cards[${index}]`, () => parseCard(card, columnIds))
  )
  unique(
    cards.map((card) => card.id),
    'cards'
  )
  const cardIds = new Set(cards.map((card) => card.id))
  const runs = list(raw.runs, 'runs').map((run, index) => at(`runs[${index}]`, () => parseRun(run)))
  unique(
    runs.map((run) => run.id),
    'runs'
  )
  // The domain keeps a run after its card or column is deleted unless it is still queued, so
  // only a queued run with a missing card or column is damage. Runs in flight or finished stay.
  const kept = runs.filter(
    (run) => run.state !== 'queued' || (cardIds.has(run.cardId) && columnIds.has(run.columnId))
  )
  const data: BoardData = {
    version: CURRENT_VERSION,
    revision: whole(raw.revision, 'The revision'),
    columns,
    cards,
    runs: kept
  }
  return { data, droppedRuns: runs.length - kept.length }
}

export function parseBoard(value: unknown): ParsedBoard {
  try {
    return { ok: true, ...inEnglish(() => parse(value)) }
  } catch (error) {
    if (error instanceof Refusal) {
      return { ok: false, error: error.message }
    }
    throw error
  }
}
