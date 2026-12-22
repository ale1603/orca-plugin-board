import { launchKey } from '../../src/shared/queue'
import type { BoardData, Card, Rule, Run } from '../../src/shared/types'
import type { FakeHost } from '../fake-host'
import type { FakeStorage } from '../fake-storage'

// An invented board: four columns, twelve cards (two with long titles), two rules on Review and
// runs in each state that survives the worker's start (see `seedHost`).

const T = 1_700_000_000_000

const card = (id: string, title: string, columnId: string, moveSeq = 1): Card => ({
  id,
  title,
  columnId,
  moveSeq,
  createdAt: T,
  updatedAt: T
})

export const RULES: Rule[] = [
  {
    id: 'rule-code-review',
    name: 'Code review',
    enabled: true,
    agent: 'claude',
    prompt: 'Review the change described in the card and list anything that should be fixed.',
    target: { mode: 'existing', workspaceId: 'ws-main' }
  },
  {
    id: 'rule-security',
    name: 'Security pass',
    enabled: true,
    agent: 'codex',
    prompt: 'Look for security problems in the change described in the card.',
    target: { mode: 'new', projectId: 'proj-app', hostId: 'local', nameTemplate: 'check-{title}' }
  }
]

type RunInput = Pick<Run, 'id' | 'cardId' | 'ruleId' | 'state'> & Partial<Run>

const run = (input: RunInput): Run => {
  const parts = { columnId: 'col-review', attempt: 0, moveSeq: 2, ...input }
  return { createdAt: T, updatedAt: T, ...parts, key: launchKey(parts) }
}

export function seededBoard(): BoardData {
  return {
    version: 1,
    revision: 7,
    columns: [
      { id: 'col-todo', name: 'Todo', rules: [] },
      { id: 'col-doing', name: 'Doing', rules: [] },
      { id: 'col-review', name: 'Review', rules: RULES },
      { id: 'col-done', name: 'Done', rules: [] }
    ],
    cards: [
      card('card-notes', 'Write the release notes', 'col-todo'),
      card('card-login', 'Fix flaky login test', 'col-todo'),
      card('card-shortcuts', 'Add keyboard shortcuts to the settings page', 'col-todo'),
      card(
        'card-runner',
        'Bump the test runner to the next major version and update every snapshot that changes because of the new default serializer and the stricter comparison of class instances',
        'col-todo'
      ),
      card(
        'card-config',
        'Find out why config/environments/staging-override-for-preview-servers.json is ignored',
        'col-todo'
      ),
      card('card-dates', 'Migrate the date helpers to the new locale API', 'col-doing', 3),
      card('card-onboarding', 'Draft the onboarding checklist', 'col-doing'),
      card('card-memory', 'Investigate the memory spike in the preview server', 'col-doing'),
      card('card-search', 'Speed up the search index rebuild', 'col-review', 2),
      card('card-export', 'Handle empty states in the export dialog', 'col-review', 2),
      card('card-storage', 'Document the plugin storage limits', 'col-review', 2),
      card('card-flags', 'Clean up unused feature flags', 'col-review', 2)
    ],
    runs: [
      run({ id: 'run-1', cardId: 'card-flags', ruleId: 'rule-code-review', state: 'done' }),
      run({ id: 'run-2', cardId: 'card-flags', ruleId: 'rule-security', state: 'done' }),
      run({
        id: 'run-3',
        cardId: 'card-dates',
        ruleId: 'rule-code-review',
        state: 'failed',
        message: 'The agent ended with outcome "failure".',
        workspaceId: 'ws-main',
        terminalId: 'term-3'
      }),
      run({
        id: 'run-4',
        cardId: 'card-search',
        ruleId: 'rule-code-review',
        state: 'running',
        workspaceId: 'ws-main',
        terminalId: 'term-11'
      }),
      run({ id: 'run-5', cardId: 'card-search', ruleId: 'rule-security', state: 'done' }),
      // Waits behind run-4: one run of a rule at a time.
      run({ id: 'run-6', cardId: 'card-export', ruleId: 'rule-code-review', state: 'queued' }),
      run({
        id: 'run-7',
        cardId: 'card-storage',
        ruleId: 'rule-security',
        state: 'needs-you',
        workspaceId: 'ws-check-storage'
      })
    ]
  }
}

// A `board.load` answer as a worker would give it; `epoch` names a worker life other than the
// scenario's own unless one is given.
export const loadReply = (data: BoardData, extra: { readOnly?: boolean; epoch?: string } = {}) => ({
  data,
  readOnly: extra.readOnly ?? false,
  newerVersion: false,
  notices: [],
  epoch: extra.epoch ?? 'fixture-epoch'
})

// The seeded cards, read-only: the worker never sends both (a board it cannot write is empty or
// not shown), but the panel's read-only controls are checked on a full board.
export const readOnlyReply = () => loadReply(seededBoard(), { readOnly: true })

// A queued run of a card that does not exist: the worker drops it when it loads the board.
export const orphanRun = (): Run =>
  run({ id: 'run-orphan', cardId: 'card-gone', ruleId: 'rule-code-review', state: 'queued' })

// The states the seeded runs must still have once the worker has started.
export const SEEDED_RUN_STATES: Record<string, Run['state']> = {
  'run-1': 'done',
  'run-2': 'done',
  'run-3': 'failed',
  'run-4': 'running',
  'run-5': 'done',
  'run-6': 'queued',
  'run-7': 'needs-you'
}

// The worker checks live runs against Orca when it starts: their workspace and terminal must be
// listed, or they end as `unknown`.
export function seedHost(host: FakeHost): void {
  host.setWorkspaces([
    { id: 'ws-main', name: 'main', projectId: 'proj-app', hostId: 'local' },
    { id: 'ws-check-storage', name: 'check-storage', projectId: 'proj-app', hostId: 'local' }
  ])
  host.setAgents('ws-main', [{ terminalId: 'term-11', agent: 'claude', state: 'working' }])
}

export function seedBoard({ storage, host }: { storage: FakeStorage; host: FakeHost }): void {
  storage.seed('board', seededBoard())
  seedHost(host)
}
