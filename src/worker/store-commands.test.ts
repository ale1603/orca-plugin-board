import { describe, expect, it } from 'vitest'
import { FakeStorage } from '../../test/fake-storage'
import { applied, board, run } from '../shared/test-data'
import { BoardStore } from './board-store'

// `save` refuses a board that `load` would call damaged, so every board the domain can produce
// has to get through it, or the board would lock up after that command.
const commands: [string, object][] = [
  ['card.add', { type: 'card.add', columnId: 'col-review', title: 'Plan the sprint' }],
  ['card.rename', { type: 'card.rename', cardId: 'card-notes', title: 'Write the changelog' }],
  [
    'card.move within a column',
    { type: 'card.move', cardId: 'card-notes', toColumnId: 'col-todo', toIndex: 1 }
  ],
  [
    'card.move across columns',
    { type: 'card.move', cardId: 'card-notes', toColumnId: 'col-review', toIndex: 0 }
  ],
  ['card.delete', { type: 'card.delete', cardId: 'card-login' }],
  ['column.add', { type: 'column.add', name: 'Archive' }],
  ['column.rename', { type: 'column.rename', columnId: 'col-doing', name: 'In progress' }],
  ['column.move', { type: 'column.move', columnId: 'col-done', toIndex: 0 }],
  ['column.delete', { type: 'column.delete', columnId: 'col-doing', moveCardsTo: 'col-todo' }],
  [
    'rule.add for an existing workspace',
    {
      type: 'rule.add',
      columnId: 'col-doing',
      name: 'Plan',
      agent: 'claude',
      prompt: 'Outline the steps',
      target: { mode: 'existing', workspaceId: 'ws-main' }
    }
  ],
  [
    'rule.add for a new workspace with a host and a name template',
    {
      type: 'rule.add',
      columnId: 'col-doing',
      name: 'Plan',
      agent: 'codex',
      prompt: 'Outline the steps',
      target: {
        mode: 'new',
        projectId: 'proj-app',
        hostId: 'local',
        nameTemplate: 'plan-{title}'
      }
    }
  ],
  ['rule.update, one field', { type: 'rule.update', ruleId: 'rule-review', name: 'Check' }],
  [
    'rule.update, the target',
    { type: 'rule.update', ruleId: 'rule-review', target: { mode: 'new', projectId: 'proj-app' } }
  ],
  ['rule.delete', { type: 'rule.delete', ruleId: 'rule-risks' }],
  ['run.retry', { type: 'run.retry', runId: 'run-1' }],
  ['run.dismiss', { type: 'run.dismiss', runId: 'run-1' }]
]

async function storeWithBoard() {
  const storage = new FakeStorage()
  const store = new BoardStore(storage)
  await store.load()
  return { storage, store }
}

describe('boards the domain produces', () => {
  it.each(commands)('%s: saves and loads back', async (_name, command) => {
    const { storage, store } = await storeWithBoard()
    const before = board({ runs: [run({ state: 'failed', message: 'The agent stopped.' })] })
    const result = await store.save(applied(before, command).data)
    expect(result).toMatchObject({ ok: true })
    expect(await new BoardStore(storage).load()).toEqual({
      ok: true,
      data: result.ok && result.data,
      readOnly: false
    })
  })

  it('accepts a run updated the way the launcher does, with fields set to undefined', async () => {
    const { storage, store } = await storeWithBoard()
    const updated = {
      ...run({ state: 'launching' }),
      state: 'running' as const,
      terminalId: 'term-1',
      workspaceId: undefined,
      message: undefined,
      note: undefined
    }
    const result = await store.save(board({ runs: [updated] }))
    expect(result).toMatchObject({ ok: true })
    const reloaded = await new BoardStore(storage).load()
    expect(reloaded.ok && reloaded.data.runs).toEqual([updated])
    expect(reloaded).not.toHaveProperty('notice')
  })
})
