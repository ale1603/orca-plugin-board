import { describe, expect, it } from 'vitest'
import { required } from './context'
import { LIMITS } from './limits'
import { nextToLaunch } from './queue'
import { applied, board, refused, rule, run, testContext } from './test-data'
import type { BoardData, Rule } from './types'

const target = { mode: 'existing', workspaceId: 'ws-main' }
const newRule = {
  type: 'rule.add',
  columnId: 'col-doing',
  name: 'Lint',
  agent: 'claude',
  prompt: 'Run the linter and summarize',
  target
}
const rulesOf = (data: BoardData, columnId: string): Rule[] =>
  required(
    data.columns.find((column) => column.id === columnId),
    'column'
  ).rules

describe('rule.add', () => {
  it('appends an enabled rule with a new id and does not queue anything for existing cards', () => {
    const { data, queued } = applied(board(), newRule)
    expect(rulesOf(data, 'col-doing')).toEqual([
      {
        id: 'id-1',
        name: 'Lint',
        enabled: true,
        agent: 'claude',
        prompt: 'Run the linter and summarize',
        target
      }
    ])
    expect(queued).toEqual([])
    expect(data.runs).toEqual([])
  })

  it('keeps enabled: false, a new-workspace target and its name template', () => {
    const { data } = applied(board(), {
      ...newRule,
      enabled: false,
      target: { mode: 'new', projectId: 'proj-app', nameTemplate: ' fix-{title} ' }
    })
    expect(rulesOf(data, 'col-doing')[0]).toMatchObject({
      enabled: false,
      target: { mode: 'new', projectId: 'proj-app', nameTemplate: 'fix-{title}' }
    })
  })

  it('keeps the host of a new-workspace target', () => {
    const { data } = applied(board(), {
      ...newRule,
      target: {
        mode: 'new',
        projectId: 'proj-app',
        hostId: ' ssh:box ',
        nameTemplate: 'fix-{title}'
      }
    })
    expect(rulesOf(data, 'col-doing')[0]?.target).toEqual({
      mode: 'new',
      projectId: 'proj-app',
      hostId: 'ssh:box',
      nameTemplate: 'fix-{title}'
    })
  })

  it('drops an empty name template', () => {
    const { data } = applied(board(), {
      ...newRule,
      target: { mode: 'new', projectId: 'proj-app', nameTemplate: '' }
    })
    expect(rulesOf(data, 'col-doing')[0]?.target).toEqual({ mode: 'new', projectId: 'proj-app' })
  })

  it('refuses an eleventh rule in a column', () => {
    const ten = Array.from({ length: LIMITS.rulesPerColumn }, (_, index) =>
      rule({ id: `rule-${index}`, name: `Rule ${index}` })
    )
    const full = board({
      columns: board().columns.map((column) =>
        column.id === 'col-doing' ? { ...column, rules: ten } : column
      )
    })
    expect(refused(full, newRule)).toBe('A column holds at most 10 rules.')
  })

  it('refuses a name taken in the column in any letter case, but allows it in another column', () => {
    expect(refused(board(), { ...newRule, columnId: 'col-review', name: 'rISKS' })).toBe(
      'This column already has a rule with that name.'
    )
    expect(applied(board(), { ...newRule, name: 'Risks' }).data).toBeDefined()
  })

  it.each([
    ['name', '  ', /rule name cannot be empty/],
    ['name', 'x'.repeat(LIMITS.ruleName + 1), /rule name is too long/],
    ['agent', '', /agent cannot be empty/],
    ['agent', 'two\nlines', /control characters/],
    ['agent', 'x'.repeat(LIMITS.agentId + 1), /agent is too long/],
    ['agent', 'bad\u001bagent', /control characters/],
    ['name', 'bad\u202ename', /control characters/],
    ['prompt', 'run \u001b[2J', /control characters/],
    ['prompt', ' \n ', /prompt cannot be empty/],
    ['prompt', 'x'.repeat(LIMITS.prompt + 1), /prompt is too long/]
  ])('refuses %s %j', (field, value, message) => {
    expect(refused(board(), { ...newRule, [field]: value })).toMatch(message)
  })

  it('names the prompt limit of 2000 characters in the refusal', () => {
    expect(refused(board(), { ...newRule, prompt: 'x'.repeat(2001) })).toBe(
      'The prompt is too long (at most 2000 characters).'
    )
  })

  it('accepts a prompt of exactly the limit', () => {
    const prompt = 'x'.repeat(LIMITS.prompt)
    expect(rulesOf(applied(board(), { ...newRule, prompt }).data, 'col-doing')[0]?.prompt).toBe(
      prompt
    )
  })

  it.each([
    ['an unknown mode', { mode: 'anywhere' }],
    ['a missing workspace', { mode: 'existing' }],
    ['a missing project', { mode: 'new' }],
    ['an unknown field', { mode: 'existing', workspaceId: 'ws-main', extra: true }],
    ['a field of the other mode', { mode: 'existing', workspaceId: 'ws-main', projectId: 'p' }],
    ['a host on an existing-workspace target', { mode: 'existing', workspaceId: 'w', hostId: 'h' }],
    ['an empty host', { mode: 'new', projectId: 'p', hostId: '' }],
    ['a host that is not text', { mode: 'new', projectId: 'p', hostId: 3 }],
    ['a host over several lines', { mode: 'new', projectId: 'p', hostId: 'a\nb' }],
    ['a placeholder other than {title}', { mode: 'new', projectId: 'p', nameTemplate: '{branch}' }],
    ['a target that is not an object', 'ws-main']
  ])('refuses %s in the target', (_label, bad) => {
    expect(refused(board(), { ...newRule, target: bad })).not.toBe('')
  })

  it('accepts {title} in the name template and refuses an unknown column', () => {
    const ok = { mode: 'new', projectId: 'p', nameTemplate: 'review-{title}-{title}' }
    expect(applied(board(), { ...newRule, target: ok }).data).toBeDefined()
    expect(refused(board(), { ...newRule, columnId: 'col-nope' })).toBe('Column not found.')
  })
})

describe('rule.update', () => {
  const update = { type: 'rule.update', ruleId: 'rule-risks' }

  it('changes only the given fields', () => {
    const { data } = applied(board(), { ...update, prompt: ' List the risks ', enabled: false })
    expect(rulesOf(data, 'col-review')[1]).toEqual({
      ...rule({ id: 'rule-risks', name: 'Risks', agent: 'codex' }),
      prompt: 'List the risks',
      enabled: false,
      target: { mode: 'new', projectId: 'proj-app', nameTemplate: 'review-{title}' }
    })
    expect(rulesOf(data, 'col-review').map((entry) => entry.id)).toEqual([
      'rule-review',
      'rule-risks',
      'rule-draft'
    ])
  })

  it('replaces the whole target', () => {
    const { data } = applied(board(), { ...update, target })
    expect(rulesOf(data, 'col-review')[1]?.target).toEqual(target)
  })

  it('can enable a disabled rule and rename a rule in another letter case', () => {
    const enabled = applied(board(), { type: 'rule.update', ruleId: 'rule-draft', enabled: true })
    expect(rulesOf(enabled.data, 'col-review')[2]?.enabled).toBe(true)
    const renamed = applied(board(), { ...update, name: 'RISKS' })
    expect(rulesOf(renamed.data, 'col-review')[1]?.name).toBe('RISKS')
  })

  it('refuses a name another rule of the column has, an empty update and an unknown rule', () => {
    expect(refused(board(), { ...update, name: 'review' })).toBe(
      'This column already has a rule with that name.'
    )
    expect(refused(board(), update)).toBe('There is nothing to update.')
    expect(refused(board(), { ...update, ruleId: 'rule-nope', name: 'x' })).toBe('Rule not found.')
  })

  it('refuses over-limit values the same way adding does', () => {
    expect(refused(board(), { ...update, prompt: 'x'.repeat(LIMITS.prompt + 1) })).toMatch(
      /too long/
    )
    expect(refused(board(), { ...update, agent: '' })).toMatch(/empty/)
    expect(refused(board(), { ...update, enabled: 'yes' })).toMatch(/true or false/)
  })

  it('never changes a run that is already queued or in flight', () => {
    const runs = [
      run({ id: 'run-1', ruleId: 'rule-risks' }),
      run({ id: 'run-2', ruleId: 'rule-risks', state: 'running', attempt: 1 })
    ]
    const { data } = applied(board({ runs }), {
      ...update,
      name: 'Security',
      agent: 'gemini',
      prompt: 'Something else',
      target,
      enabled: false
    })
    expect(data.runs).toEqual(runs)
  })

  it('a rule disabled after its run was queued still has that run in the queue', () => {
    const data = board({ runs: [run({ ruleId: 'rule-risks' })] })
    const off = applied(data, { ...update, enabled: false }).data
    expect(nextToLaunch(off).map((entry) => entry.id)).toEqual(['run-1'])
  })
})

describe('disabled rules', () => {
  const toReview = { type: 'card.move', cardId: 'card-notes', toColumnId: 'col-review', toIndex: 0 }

  it('never enqueue a run, and do again once enabled', () => {
    const off = ['rule-review', 'rule-risks', 'rule-draft'].reduce(
      (data, ruleId) => applied(data, { type: 'rule.update', ruleId, enabled: false }).data,
      board()
    )
    const quiet = applied(off, toReview)
    expect(quiet.queued).toEqual([])
    const back = applied(quiet.data, { type: 'rule.update', ruleId: 'rule-draft', enabled: true })
    const away = applied(back.data, { ...toReview, toColumnId: 'col-todo' }, testContext())
    const again = applied(away.data, toReview, testContext())
    expect(again.data.runs.map((entry) => entry.ruleId)).toEqual(['rule-draft'])
  })
})

describe('rule.delete', () => {
  const runs = [
    run({ id: 'run-queued' }),
    run({ id: 'run-queued-other', ruleId: 'rule-risks', attempt: 0 }),
    run({ id: 'run-live', state: 'needs-you', cardId: 'card-login' }),
    run({ id: 'run-done', state: 'done', cardId: 'card-guide' })
  ]

  it('removes the rule and only the runs still waiting on it', () => {
    const { data } = applied(board({ runs }), { type: 'rule.delete', ruleId: 'rule-review' })
    expect(rulesOf(data, 'col-review').map((entry) => entry.id)).toEqual([
      'rule-risks',
      'rule-draft'
    ])
    expect(data.runs.map((entry) => entry.id)).toEqual(['run-queued-other', 'run-live', 'run-done'])
  })

  it('refuses an unknown rule', () => {
    expect(refused(board(), { type: 'rule.delete', ruleId: 'rule-nope' })).toBe('Rule not found.')
  })
})

describe('the prompt of a rule', () => {
  it('keeps its newlines and tabs, and trims the ends', () => {
    const prompt = 'Review the card:\n\t1. list the risks\n\t2. suggest tests'
    const { data } = applied(board(), { ...newRule, prompt: `  ${prompt}\n ` })
    expect(rulesOf(data, 'col-doing')[0]?.prompt).toBe(prompt)
  })
})

describe('the ids of things Orca names, in a rule', () => {
  const withTarget = (change: object) => ({ ...newRule, ...change })
  const accepted = (command: object) => expect(applied(board(), command).data).toBeDefined()

  it('take as many characters as Orca gives them: 1024 for workspace, project and host, 64 for the agent', () => {
    const long = (length: number) => 'w'.repeat(length)
    accepted(withTarget({ target: { mode: 'existing', workspaceId: long(1024) } }))
    accepted(withTarget({ target: { mode: 'new', projectId: long(1024), hostId: long(1024) } }))
    accepted(withTarget({ agent: long(64) }))
  })

  it.each([
    [
      'a workspace',
      { target: { mode: 'existing', workspaceId: 'w'.repeat(1025) } },
      /workspace is too long/
    ],
    ['a project', { target: { mode: 'new', projectId: 'p'.repeat(1025) } }, /project is too long/],
    [
      'a host',
      { target: { mode: 'new', projectId: 'p', hostId: 'h'.repeat(1025) } },
      /host is too long/
    ],
    ['an agent', { agent: 'a'.repeat(65) }, /agent is too long/]
  ])('refuse %s one character past it', (_what, change, message) => {
    expect(refused(board(), withTarget(change))).toMatch(message)
  })
})
