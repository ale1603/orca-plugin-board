import { describe, expect, it } from 'vitest'
import { applyCommand } from '../shared/commands'
import { LIMITS } from '../shared/limits'
import type { PickTargets } from '../shared/protocol'
import { board, rule, testContext } from '../shared/test-data'
import {
  botOf,
  botPatch,
  draftOf,
  draftProblems,
  EMPTY_DRAFT,
  firstProblem,
  projectKey,
  ruleCommand,
  sameEdit,
  targetOf,
  targetText,
  type RuleDraft
} from './rule-draft'

const good: RuleDraft = {
  ...EMPTY_DRAFT,
  name: 'Write tests',
  agent: 'claude',
  prompt: 'Add the missing tests.',
  workspaceId: 'ws-main'
}
const fresh: RuleDraft = {
  ...good,
  mode: 'new',
  workspaceId: '',
  projectId: 'proj-app',
  hostId: 'local',
  nameTemplate: 'tests-{title}'
}

describe('draftOf and targetOf', () => {
  it('read a rule back as it was, for either target', () => {
    const existing = rule()
    expect(targetOf(draftOf(existing))).toEqual(existing.target)
    const created = rule({
      target: { mode: 'new', projectId: 'proj-app', hostId: 'local', nameTemplate: 'x-{title}' }
    })
    expect(targetOf(draftOf(created))).toEqual(created.target)
    expect(draftOf(created)).toMatchObject({ name: 'Review', agent: 'claude', enabled: true })
  })

  it('leave a blank host or template out, as the worker refuses them empty', () => {
    expect(targetOf({ ...fresh, hostId: '  ', nameTemplate: ' ' })).toEqual({
      mode: 'new',
      projectId: 'proj-app'
    })
  })

  it('ignore the other mode’s fields', () => {
    expect(targetOf({ ...good, projectId: 'proj-app' })).toEqual({
      mode: 'existing',
      workspaceId: 'ws-main'
    })
  })
})

describe('draftProblems', () => {
  it('names every empty required field in the worker’s words', () => {
    expect(draftProblems(EMPTY_DRAFT)).toEqual({
      name: 'The rule name cannot be empty.',
      agent: 'The agent cannot be empty.',
      prompt: 'The prompt cannot be empty.',
      workspaceId: 'The workspace cannot be empty.'
    })
    expect(firstProblem(draftProblems(EMPTY_DRAFT))).toBe('name')
  })

  it('finds nothing wrong in a good draft of either mode', () => {
    expect(firstProblem(draftProblems(good))).toBeUndefined()
    expect(firstProblem(draftProblems(fresh))).toBeUndefined()
  })

  it('counts a prompt as the worker does: trimmed, newlines kept', () => {
    const at = 'x'.repeat(LIMITS.prompt)
    expect(draftProblems({ ...good, prompt: `\n ${at} \n` }).prompt).toBeUndefined()
    expect(draftProblems({ ...good, prompt: `${at}y` }).prompt).toBe(
      'The prompt is too long (at most 2000 characters).'
    )
    expect(draftProblems({ ...good, prompt: 'one\n\ntwo\tthree' }).prompt).toBeUndefined()
    expect(draftProblems({ ...good, prompt: 'bad \u001b[2J' }).prompt).toBe(
      'The prompt cannot contain control characters or text-direction marks.'
    )
  })

  it('checks the new-workspace fields only in that mode', () => {
    expect(draftProblems({ ...good, nameTemplate: '{nope}' }).nameTemplate).toBeUndefined()
    const problems = draftProblems({ ...fresh, projectId: ' ', nameTemplate: 'x-{branch}' })
    expect(problems.projectId).toBe('The project cannot be empty.')
    expect(problems.nameTemplate).toBe('The name template only supports {title}.')
    expect(problems.workspaceId).toBeUndefined()
    expect(firstProblem(problems)).toBe('projectId')
  })

  it('refuses ids that are too long', () => {
    expect(draftProblems({ ...good, agent: 'a'.repeat(65) }).agent).toBe(
      'The agent is too long (at most 64 characters).'
    )
    expect(draftProblems({ ...fresh, hostId: 'h'.repeat(1025) }).hostId).toBe(
      'The host is too long (at most 1024 characters).'
    )
  })

  // The form sends only what it finds no problem in, so it must agree with the worker both ways.
  it.each<[string, RuleDraft]>([
    ['good', good],
    ['fresh', fresh],
    ['empty', EMPTY_DRAFT],
    ['name with newlines', { ...good, name: 'Write\n tests' }],
    ['name too long', { ...good, name: 'n'.repeat(81) }],
    ['name with a bidi mark', { ...good, name: 'Write ‮ tests' }],
    ['blank agent', { ...good, agent: '   ' }],
    ['prompt too long', { ...good, prompt: 'p'.repeat(2001) }],
    ['blank workspace', { ...good, workspaceId: '  ' }],
    ['workspace with a tab', { ...good, workspaceId: 'ws\tmain' }],
    ['blank project', { ...fresh, projectId: '' }],
    ['bad template', { ...fresh, nameTemplate: '{title}-{date}' }],
    ['template too long', { ...fresh, nameTemplate: 't'.repeat(201) }],
    ['blank host', { ...fresh, hostId: ' ' }],
    ['off', { ...good, enabled: false }]
  ])('agrees with the worker on a %s draft', (_name, draft) => {
    const clean = firstProblem(draftProblems(draft)) === undefined
    const data = board()
    expect(applyCommand(data, ruleCommand(draft, 'col-todo'), testContext()).ok).toBe(clean)
    expect(
      applyCommand(data, ruleCommand(draft, 'col-review', 'rule-risks'), testContext()).ok
    ).toBe(clean)
  })
})

describe('ruleCommand', () => {
  it('adds a rule with its on/off setting', () => {
    expect(ruleCommand({ ...good, enabled: false }, 'col-todo')).toEqual({
      type: 'rule.add',
      columnId: 'col-todo',
      name: 'Write tests',
      agent: 'claude',
      prompt: 'Add the missing tests.',
      target: { mode: 'existing', workspaceId: 'ws-main' },
      enabled: false
    })
  })

  it('updates a rule without touching its switch, which is the list’s', () => {
    expect(ruleCommand({ ...fresh, enabled: false }, 'col-review', 'rule-risks')).toEqual({
      type: 'rule.update',
      ruleId: 'rule-risks',
      name: 'Write tests',
      agent: 'claude',
      prompt: 'Add the missing tests.',
      target: { mode: 'new', projectId: 'proj-app', hostId: 'local', nameTemplate: 'tests-{title}' }
    })
  })
})

describe('sameEdit', () => {
  const base = rule({
    target: { mode: 'new', projectId: 'proj-app', hostId: 'local', nameTemplate: 'x-{title}' }
  })

  it('a rule changed in anything the form edits is not the same edit', () => {
    expect(sameEdit(base, { ...base })).toBe(true)
    for (const changed of [
      { ...base, name: 'Renamed' },
      { ...base, agent: 'codex' },
      { ...base, prompt: 'Something else.' },
      { ...base, target: { mode: 'new', projectId: 'proj-app', hostId: 'box' } } as const,
      { ...base, target: { mode: 'existing', workspaceId: 'ws-main' } } as const
    ]) {
      expect(sameEdit(base, changed)).toBe(false)
    }
  })

  it('the on/off switch is the list’s: flipping it keeps the edit the same', () => {
    expect(sameEdit(base, { ...base, enabled: !base.enabled })).toBe(true)
  })

  it('the order of the target’s fields does not matter', () => {
    const reordered = rule({
      target: { nameTemplate: 'x-{title}', hostId: 'local', projectId: 'proj-app', mode: 'new' }
    })
    expect(sameEdit(base, reordered)).toBe(true)
  })
})

describe('targetText and projectKey', () => {
  const lists: PickTargets = {
    workspaces: [{ id: 'ws-main', name: 'main', projectId: 'proj-app', hostId: 'local' }],
    projects: [
      { id: 'proj-app', name: 'app on this computer', hostId: 'local' },
      { id: 'proj-app', name: 'app on the build box', hostId: 'box' }
    ],
    agents: [],
    bots: [],
    failed: []
  }

  it('names the workspace or project when Orca listed it, else shows the id', () => {
    expect(targetText({ mode: 'existing', workspaceId: 'ws-main' }, lists)).toBe(
      'In the workspace main'
    )
    expect(targetText({ mode: 'existing', workspaceId: 'ws-gone' }, lists)).toBe(
      'In the workspace ws-gone'
    )
    expect(targetText({ mode: 'existing', workspaceId: 'ws-main' }, undefined)).toBe(
      'In the workspace ws-main'
    )
  })

  it('tells projects with the same id apart by host', () => {
    expect(targetText({ mode: 'new', projectId: 'proj-app', hostId: 'box' }, lists)).toBe(
      'In a new workspace of app on the build box'
    )
    expect(targetText({ mode: 'new', projectId: 'proj-app' }, lists)).toBe(
      'In a new workspace of app on this computer'
    )
    expect(projectKey('proj-app', 'local')).not.toBe(projectKey('proj-app', 'box'))
    expect(projectKey('c', 'a,b')).not.toBe(projectKey('b,c', 'a'))
  })
})

describe('running a bot', () => {
  const reviewer = { name: 'reviewer', workspaceId: 'folder:7', agent: 'claude' }
  const scribe = { name: 'scribe', workspaceId: 'folder:8', agent: null }
  const bots: PickTargets['bots'] = [reviewer, scribe]
  const lists: PickTargets = { workspaces: [], projects: [], agents: [], bots, failed: [] }

  it('fills the bot’s workspace and agent, and keeps the typed agent when the bot names none', () => {
    expect(botPatch(reviewer)).toEqual({
      mode: 'existing',
      workspaceId: 'folder:7',
      agent: 'claude'
    })
    expect(botPatch(scribe)).toEqual({ mode: 'existing', workspaceId: 'folder:8' })
  })

  it('finds the bot of a draft by its workspace, only for a rule that runs in an existing one', () => {
    expect(botOf({ ...good, workspaceId: 'folder:7' }, lists)?.name).toBe('reviewer')
    expect(botOf({ ...good, workspaceId: 'ws-main' }, lists)).toBeUndefined()
    expect(botOf({ ...good, mode: 'new', workspaceId: 'folder:7' }, lists)).toBeUndefined()
    expect(botOf({ ...good, workspaceId: 'folder:7' }, undefined)).toBeUndefined()
  })

  it('names the bot where a rule runs in its home', () => {
    expect(targetText({ mode: 'existing', workspaceId: 'folder:7' }, lists)).toBe(
      'As the bot reviewer'
    )
  })
})
