import { describe, expect, it, vi } from 'vitest'
import { board } from '../shared/test-data'
import { statusEvent } from '../../test/fake-host'
import { createFakeOrca } from '../../test/fake-orca'
import activate, { deactivate } from './main'

// Orca's side of the host calls, as `host.call` sees it: the method name and its params.
function orcaHost() {
  const calls: { method: string; params: unknown }[] = []
  const call = async (method: string, params?: unknown): Promise<unknown> => {
    calls.push({ method, params })
    switch (method) {
      case 'workspace.list':
        return {
          workspaces: [{ id: 'ws-main', name: 'main', projectId: 'proj-app', hostId: 'local' }],
          truncated: false
        }
      case 'project.list':
        return {
          projects: [{ id: 'proj-app', name: 'app', kind: 'git', hostId: 'local' }],
          truncated: false
        }
      case 'agents.list':
        return { agents: [{ terminalId: 'term-9', agent: 'codex', state: 'working' }] }
      case 'agent.launch':
        return { terminalId: 'term-1' }
      case 'workspace.create':
        return { workspaceId: 'ws-new-1' }
      default:
        throw new Error(`Unexpected host call ${method}.`)
    }
  }
  return { calls, call }
}

describe('the worker entry', () => {
  it('serves the panel over Orca, starts the agents of a moved card, and follows them to the end', async () => {
    const { calls, call } = orcaHost()
    const fake = createFakeOrca({ call })
    fake.storage.seed('board', board())
    activate(fake.orca)

    const loaded = await fake.request('board.load')
    expect(loaded).toMatchObject({ readOnly: false, data: { revision: 1 } })
    // No run is live, so starting up asked Orca nothing.
    expect(calls).toEqual([])

    expect(await fake.request('board.pickTargets')).toEqual({
      workspaces: [{ id: 'ws-main', name: 'main', projectId: 'proj-app', hostId: 'local' }],
      projects: [{ id: 'proj-app', name: 'app', hostId: 'local' }],
      agents: ['codex'],
      bots: [],
      failed: []
    })

    await fake.request('board.command', {
      command: { type: 'card.move', cardId: 'card-notes', toColumnId: 'col-review', toIndex: 0 }
    })
    await vi.waitFor(() => {
      expect(calls.map((entry) => entry.method)).toContain('agent.launch')
      expect(calls.map((entry) => entry.method)).toContain('workspace.create')
    })
    expect(calls.find((entry) => entry.method === 'agent.launch')?.params).toMatchObject({
      workspaceId: 'ws-main',
      agent: 'claude'
    })

    fake.host.emitStatus(
      statusEvent({ state: 'done', outcome: 'success', receivedAt: 9, terminalId: 'term-1' })
    )
    await vi.waitFor(async () => {
      expect(await fake.request('board.load')).toMatchObject({
        data: { runs: [{ state: 'done' }, { state: 'running' }] }
      })
    })
    expect(fake.posts.length).toBeGreaterThan(0)
    expect(fake.logs).toEqual([])

    await deactivate()
    expect(fake.handlers.size).toBe(0)
  })

  it('can be stopped before it was ever started', async () => {
    await expect(deactivate()).resolves.toBeUndefined()
  })
})
