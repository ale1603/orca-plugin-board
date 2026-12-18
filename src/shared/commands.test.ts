import { describe, expect, it } from 'vitest'
import { applyCommand } from './commands'
import { LIMITS } from './limits'
import { applied, board, deepFreeze, refused, run, testContext } from './test-data'

const target = { mode: 'existing', workspaceId: 'ws-main' }

// One valid command of every type, valid on `board({ runs: [failed run] })`.
const VALID: Record<string, unknown>[] = [
  { type: 'card.add', columnId: 'col-todo', title: 'Plan the sprint' },
  { type: 'card.rename', cardId: 'card-notes', title: 'Write the changelog' },
  { type: 'card.move', cardId: 'card-notes', toColumnId: 'col-review', toIndex: 0 },
  { type: 'card.delete', cardId: 'card-notes' },
  { type: 'column.add', name: 'Blocked' },
  { type: 'column.rename', columnId: 'col-todo', name: 'Backlog' },
  { type: 'column.move', columnId: 'col-done', toIndex: 0 },
  { type: 'column.delete', columnId: 'col-todo', moveCardsTo: 'col-review' },
  {
    type: 'rule.add',
    columnId: 'col-doing',
    name: 'Lint',
    agent: 'claude',
    prompt: 'Run the linter',
    target
  },
  { type: 'rule.update', ruleId: 'rule-risks', prompt: 'List the risks' },
  { type: 'rule.delete', ruleId: 'rule-draft' },
  { type: 'run.retry', runId: 'run-1' },
  { type: 'run.dismiss', runId: 'run-1' }
]
const withFailedRun = () => board({ runs: [run({ state: 'failed' })] })

describe('applyCommand input', () => {
  it.each(VALID)('accepts %j', (command) => {
    expect(applyCommand(withFailedRun(), command, testContext()).ok).toBe(true)
  })

  it.each([null, undefined, 'card.add', 5, true, []])('refuses %j as a command', (input) => {
    expect(refused(board(), input)).toBe('The command must be an object.')
  })

  it.each([
    {},
    { type: 5 },
    { type: 'card.explode' },
    { type: 'toString' },
    { type: 'constructor' },
    { type: '__proto__' },
    { type: 'card.add ' }
  ])('refuses %j as an unknown command', (input) => {
    expect(refused(board(), input)).toBe('Unknown command.')
  })

  it.each(VALID)('refuses an unknown field on %j', (command) => {
    const extra = { ...command, unexpected: 1 }
    expect(refused(withFailedRun(), extra)).toBe('The command has a field that is not allowed.')
  })

  it('treats a field set to undefined as absent, as JSON would drop it', () => {
    const optional = { type: 'column.delete', columnId: 'col-done', moveCardsTo: undefined }
    expect(applyCommand(board(), optional, testContext()).ok).toBe(true)
    const unknown = { type: 'card.delete', cardId: 'card-notes', extra: undefined }
    expect(applyCommand(board(), unknown, testContext()).ok).toBe(true)
  })

  it.each([
    [
      'a number for a title',
      { type: 'card.add', columnId: 'col-todo', title: 5 },
      /title must be text/
    ],
    ['a missing title', { type: 'card.add', columnId: 'col-todo' }, /title must be text/],
    ['a missing id', { type: 'card.delete' }, /card is not a valid id/],
    ['an id with a colon', { type: 'card.delete', cardId: 'card:1' }, /card is not a valid id/],
    ['an id with a space', { type: 'card.delete', cardId: 'card 1' }, /card is not a valid id/],
    ['an empty id', { type: 'card.delete', cardId: '' }, /card is not a valid id/],
    [
      'an id past 64 characters',
      { type: 'card.delete', cardId: 'a'.repeat(65) },
      /card is not a valid id/
    ],
    [
      'a negative index',
      { type: 'column.move', columnId: 'col-done', toIndex: -1 },
      /whole number/
    ],
    [
      'a fractional index',
      { type: 'column.move', columnId: 'col-done', toIndex: 0.5 },
      /whole number/
    ],
    [
      'an index as text',
      { type: 'column.move', columnId: 'col-done', toIndex: '0' },
      /whole number/
    ],
    [
      'a NaN index',
      { type: 'column.move', columnId: 'col-done', toIndex: Number.NaN },
      /whole number/
    ],
    [
      'null for moveCardsTo',
      { type: 'column.delete', columnId: 'col-done', moveCardsTo: null },
      /column is not a valid id/
    ],
    [
      'text for enabled',
      { type: 'rule.update', ruleId: 'rule-draft', enabled: 'true' },
      /true or false/
    ]
  ])('refuses %s', (_label, command, message) => {
    expect(refused(board(), command)).toMatch(message)
  })

  it('does not repeat hostile input in the refusal', () => {
    const hostile = '<img src=x onerror=alert(1)>'
    expect(refused(board(), { type: 'card.delete', cardId: hostile })).not.toContain(hostile)
    expect(refused(board(), { ...VALID[0], [hostile]: 1 })).not.toContain(hostile)
  })

  it('refuses over-limit text with a message that names the limit', () => {
    expect(
      refused(board(), { type: 'card.add', columnId: 'col-todo', title: 'x'.repeat(301) })
    ).toBe('The card title is too long (at most 300 characters).')
  })
})

describe('applyCommand purity', () => {
  it.each(VALID)('does not change its input for %j', (command) => {
    const data = withFailedRun()
    const before = structuredClone(data)
    applyCommand(deepFreeze(data), deepFreeze(structuredClone(command)), testContext())
    expect(data).toEqual(before)
  })

  it.each(VALID)('gives the same output for the same input: %j', (command) => {
    const first = applyCommand(withFailedRun(), command, testContext())
    const second = applyCommand(withFailedRun(), command, testContext())
    expect(second).toEqual(first)
  })

  it.each(VALID)('leaves the revision to the store: %j', (command) => {
    const data = { ...withFailedRun(), revision: 41 }
    expect(applied(data, command).data.revision).toBe(41)
  })

  it('does not share the cards, columns or runs it changed with its input', () => {
    const data = withFailedRun()
    const result = applied(data, { type: 'card.rename', cardId: 'card-notes', title: 'New' })
    expect(result.data.cards).not.toBe(data.cards)
    expect(data.cards[0]?.title).toBe('Write the release notes')
  })

  it('refuses without a half-applied result', () => {
    const result = applyCommand(
      board(),
      { type: 'card.delete', cardId: 'card-nope' },
      testContext()
    )
    expect(result).toEqual({ ok: false, error: 'Card not found.' })
  })

  it('lets an error that is not a refusal through', () => {
    const ctx = {
      now: 1,
      newId: () => {
        throw new Error('id source is down')
      }
    }
    const add = { type: 'card.add', columnId: 'col-todo', title: 'x' }
    expect(() => applyCommand(board(), add, ctx)).toThrow('id source is down')
  })
})

describe('applyCommand history', () => {
  it('prunes the history of a card as part of the command', () => {
    const runs = Array.from({ length: LIMITS.historyPerCard + 10 }, (_, index) =>
      run({ id: `run-${index}`, state: 'done', attempt: index })
    )
    const { data } = applied(board({ runs }), {
      type: 'card.rename',
      cardId: 'card-notes',
      title: 'x'
    })
    expect(data.runs).toHaveLength(LIMITS.historyPerCard)
    expect(data.runs[0]?.id).toBe('run-10')
  })

  it('reports the runs it queued', () => {
    const result = applied(board(), VALID[2], testContext())
    expect(result.queued).toHaveLength(2)
    expect(result.data.runs.map((entry) => entry.id)).toEqual(result.queued)
  })
})
