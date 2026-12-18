import { describe, expect, it } from 'vitest'
import { LIMITS } from '../shared/limits'
import type { BoardData, RunState } from '../shared/types'
import { board, card, deepFreeze, rule, run } from '../shared/test-data'
import { parseBoard } from './board-parse'

const many = <T>(count: number, make: (index: number) => T): T[] =>
  Array.from({ length: count }, (_, index) => make(index))

const without = (value: object, key: string): object =>
  Object.fromEntries(Object.entries(value).filter(([name]) => name !== key))

// Every optional run field is present, so the damage cases below reach all of them.
const base = (): BoardData =>
  board({
    runs: [
      run({
        state: 'failed',
        terminalId: 'term-1',
        workspaceId: 'ws-main',
        message: 'The agent is not installed.'
      })
    ]
  })

const roundTrip = (value: unknown): unknown => JSON.parse(JSON.stringify(value))

describe('parseBoard accepts', () => {
  it('a valid board unchanged, as stored JSON', () => {
    const result = parseBoard(roundTrip(base()))
    expect(result).toEqual({ ok: true, data: base(), droppedRuns: 0 })
  })

  it('a run in every state', () => {
    const states: RunState[] = [
      'queued',
      'launching',
      'running',
      'needs-you',
      'done',
      'failed',
      'unknown',
      'dismissed'
    ]
    const runs = states.map((state, index) => run({ id: `run-${index}`, attempt: index, state }))
    const result = parseBoard(roundTrip(board({ runs })))
    expect(result).toMatchObject({ ok: true, droppedRuns: 0 })
    expect(result.ok && result.data.runs.map((entry) => entry.state)).toEqual(states)
  })

  it('a board with no cards and no runs', () => {
    expect(parseBoard(board({ cards: [], runs: [] }))).toMatchObject({ ok: true })
  })

  it('a frozen board without touching it', () => {
    expect(parseBoard(deepFreeze(base()))).toMatchObject({ ok: true })
  })

  it('exactly the limits', () => {
    const columns = many(LIMITS.columns, (index) => ({
      id: `col-${index}`,
      name: `Column ${index}`,
      rules:
        index === 0
          ? many(LIMITS.rulesPerColumn, (n) =>
              rule({ id: `rule-${n}`, name: `Rule ${n}`, prompt: 'p'.repeat(LIMITS.prompt) })
            )
          : []
    }))
    const cards = many(LIMITS.cards, (index) =>
      card({ id: `card-${index}`, columnId: 'col-1', title: 'x'.repeat(LIMITS.title) })
    )
    expect(parseBoard(board({ columns, cards, runs: [] }))).toMatchObject({ ok: true })
  })

  it('a run message over the cap, clipped instead of refused', () => {
    const long = 'x'.repeat(LIMITS.runMessage + 500)
    const result = parseBoard(roundTrip(board({ runs: [run({ state: 'failed', message: long })] })))
    expect(result.ok && result.data.runs[0]?.message).toBe('x'.repeat(LIMITS.runMessage))
  })
})

describe('parseBoard refuses', () => {
  const cases: [string, (data: BoardData) => unknown, string][] = [
    ['text', () => 'board', 'The board must be an object'],
    ['a list', () => [], 'The board must be an object'],
    ['an unknown field on the board', (data) => ({ ...data, extra: 1 }), 'Unknown field "extra"'],
    ['another version', (data) => ({ ...data, version: 2 }), 'version this plugin does not read'],
    ['a revision that is text', (data) => ({ ...data, revision: '1' }), 'revision must be a whole'],
    ['a negative revision', (data) => ({ ...data, revision: -1 }), 'revision must be a whole'],
    ['a fractional revision', (data) => ({ ...data, revision: 1.5 }), 'revision must be a whole'],
    ['columns that are not a list', (data) => ({ ...data, columns: {} }), 'columns must be a list'],
    ['no columns', (data) => ({ ...data, columns: [], cards: [] }), 'no columns'],
    [
      'too many columns',
      (data) => ({
        ...data,
        cards: [],
        columns: many(LIMITS.columns + 1, (i) => ({ id: `col-${i}`, name: `C${i}`, rules: [] }))
      }),
      'too many columns'
    ],
    [
      'two columns with the same id',
      (data) => ({ ...data, columns: [...data.columns, ...data.columns.slice(0, 1)] }),
      'columns share an id'
    ],
    [
      'a column name that is too long',
      (data) => ({
        ...data,
        columns: data.columns.map((column) => ({ ...column, name: 'x'.repeat(81) }))
      }),
      'columns[0]: The column name is too long'
    ],
    [
      'an empty column name',
      (data) => ({ ...data, columns: data.columns.map((column) => ({ ...column, name: '' })) }),
      'The column name cannot be empty'
    ],
    [
      'a column name that is not text',
      (data) => ({ ...data, columns: data.columns.map((column) => ({ ...column, name: 7 })) }),
      'The column name must be text'
    ],
    [
      'too many rules in a column',
      (data) => ({
        ...data,
        columns: [
          {
            id: 'col-todo',
            name: 'Todo',
            rules: many(LIMITS.rulesPerColumn + 1, (n) => rule({ id: `rule-${n}`, name: `R${n}` }))
          }
        ],
        cards: [],
        runs: []
      }),
      'too many rules'
    ],
    [
      'a rule id used in two columns',
      (data) => ({
        ...data,
        columns: data.columns.map((column) =>
          column.id === 'col-todo' ? { ...column, rules: [rule()] } : column
        )
      }),
      'rules share an id'
    ],
    [
      'a prompt that is too long',
      (data) => ({
        ...data,
        columns: data.columns.map((column) => ({
          ...column,
          rules: column.rules.map((entry) => ({ ...entry, prompt: 'p'.repeat(LIMITS.prompt + 1) }))
        }))
      }),
      'The prompt is too long'
    ],
    [
      'an enabled flag that is text',
      (data) => ({
        ...data,
        columns: data.columns.map((column) => ({
          ...column,
          rules: column.rules.map((entry) => ({ ...entry, enabled: 'yes' }))
        }))
      }),
      'enabled setting must be true or false'
    ],
    [
      'a rule target that runs nowhere',
      (data) => ({
        ...data,
        columns: data.columns.map((column) => ({
          ...column,
          rules: column.rules.map((entry) => ({ ...entry, target: { mode: 'elsewhere' } }))
        }))
      }),
      'rule target must run in'
    ],
    [
      'an unknown field on a rule',
      (data) => ({
        ...data,
        columns: data.columns.map((column) => ({
          ...column,
          rules: column.rules.map((entry) => ({ ...entry, color: 'red' }))
        }))
      }),
      'Unknown field "color"'
    ],
    [
      'too many cards',
      (data) => ({
        ...data,
        runs: [],
        cards: many(LIMITS.cards + 1, (i) => card({ id: `c-${i}` }))
      }),
      'too many cards'
    ],
    [
      'a card title that is too long',
      (data) => ({
        ...data,
        cards: data.cards.map((entry) => ({ ...entry, title: 'x'.repeat(LIMITS.title + 1) }))
      }),
      'The card title is too long'
    ],
    [
      'two cards with the same id',
      (data) => ({ ...data, cards: [...data.cards, ...data.cards.slice(0, 1)] }),
      'cards share an id'
    ],
    [
      'a card in a column that does not exist',
      (data) => ({ ...data, cards: [...data.cards, card({ id: 'lost', columnId: 'col-gone' })] }),
      'cards[3]: The card is in a column that does not exist'
    ],
    [
      'a card move number that is text',
      (data) => ({ ...data, cards: data.cards.map((entry) => ({ ...entry, moveSeq: '1' })) }),
      'move number must be a whole'
    ],
    [
      'an unknown field on a card',
      (data) => ({ ...data, cards: data.cards.map((entry) => ({ ...entry, done: true })) }),
      'Unknown field "done"'
    ],
    [
      'a run with no move number',
      (data) => ({ ...data, runs: data.runs.map((entry) => without(entry, 'moveSeq')) }),
      'move number must be a whole'
    ],
    [
      'a run in a state that does not exist',
      (data) => ({ ...data, runs: data.runs.map((entry) => ({ ...entry, state: 'paused' })) }),
      'run state is not known'
    ],
    [
      'two runs with the same id',
      (data) => ({ ...data, runs: [...data.runs, ...data.runs] }),
      'runs share an id'
    ],
    [
      'a run key that does not match the run',
      (data) => ({ ...data, runs: data.runs.map((entry) => ({ ...entry, key: 'other:1:x:0' })) }),
      'run key does not match'
    ],
    [
      'a negative attempt',
      (data) => ({ ...data, runs: data.runs.map((entry) => ({ ...entry, attempt: -1 })) }),
      'attempt number must be a whole'
    ],
    [
      'a run message that is not text',
      (data) => ({ ...data, runs: data.runs.map((entry) => ({ ...entry, message: 5 })) }),
      'run message must be text'
    ],
    [
      'a terminal id that is not text',
      (data) => ({ ...data, runs: data.runs.map((entry) => ({ ...entry, terminalId: 5 })) }),
      'The terminal must be text'
    ],
    [
      'an unknown field on a run',
      (data) => ({ ...data, runs: data.runs.map((entry) => ({ ...entry, extra: 1 })) }),
      'Unknown field "extra"'
    ]
  ]

  it.each(cases)('%s', (_name, damage, reason) => {
    const result = parseBoard(roundTrip(damage(base())))
    expect(result).toEqual({ ok: false, error: expect.stringContaining(reason) })
  })
})

describe('parseBoard and runs', () => {
  it('drops queued runs whose card or column is missing and counts them', () => {
    const data = board({
      runs: [
        run({ id: 'run-ok' }),
        run({ id: 'run-no-card', cardId: 'card-gone', attempt: 1 }),
        run({ id: 'run-no-column', columnId: 'col-gone', attempt: 2 })
      ]
    })
    const result = parseBoard(roundTrip(data))
    expect(result.ok && result.droppedRuns).toBe(2)
    expect(result.ok && result.data.runs.map((entry) => entry.id)).toEqual(['run-ok'])
  })

  it.each<RunState>(['launching', 'running', 'needs-you', 'done', 'failed', 'unknown'])(
    'keeps a %s run of a card and a column that are gone, as the domain leaves them',
    (state) => {
      const runs = [run({ state, cardId: 'card-gone', columnId: 'col-gone', ruleId: 'rule-gone' })]
      const result = parseBoard(roundTrip(board({ runs })))
      expect(result).toMatchObject({ ok: true, droppedRuns: 0 })
      expect(result.ok && result.data.runs).toHaveLength(1)
    }
  )

  it('reports where a damaged run is', () => {
    const runs = [run(), { ...run({ id: 'run-2', attempt: 1 }), state: 'paused' }]
    const result = parseBoard(roundTrip({ ...board(), runs }))
    expect(result).toEqual({ ok: false, error: expect.stringContaining('runs[1]:') })
  })
})
