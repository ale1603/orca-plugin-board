import { afterEach, describe, expect, it, vi } from 'vitest'
import { isRecord } from '../shared/fields'
import { MAX_INPUT_BYTES } from '../shared/protocol'
import { board, run } from '../shared/test-data'
import type { Run } from '../shared/types'
import { statusEvent } from '../../test/fake-host'
import { createFakeOrca, type FakeOrca } from '../../test/fake-orca'
import { createFakeSystem } from '../../test/fake-system'
import { unexpected } from './notices'
import { BoardService } from './service'
import { wire } from './wire'

const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

const inMain = run({ id: 'run-1', state: 'running', terminalId: 'term-1', workspaceId: 'ws-main' })
const inNew = run({ id: 'run-2', ruleId: 'rule-risks', state: 'running', workspaceId: 'ws-new-1' })

// The wire is up over the invented board and what Orca lists matches its runs, so nothing is
// closed at startup; the board has loaded.
async function started(runs: Run[] = [inMain]) {
  const fake = createFakeOrca()
  fake.storage.seed('board', board({ runs }))
  fake.host.setWorkspaces([
    { id: 'ws-main', name: 'main', projectId: 'proj-app', hostId: 'local' },
    { id: 'ws-new-1', name: 'review', projectId: 'proj-app', hostId: 'local' }
  ])
  fake.host.setAgents('ws-main', [{ terminalId: 'term-1', agent: 'claude', state: 'working' }])
  const system = createFakeSystem()
  const wired = wire(fake.orca, fake.host.port, system.port)
  await fake.request('board.load')
  return { ...fake, wired, system }
}

const revisionOf = async (fake: FakeOrca): Promise<number> => {
  const reply = await fake.request('board.load')
  if (!isRecord(reply) || !isRecord(reply.data) || typeof reply.data.revision !== 'number') {
    throw new Error('The reply to board.load has no revision.')
  }
  return reply.data.revision
}

const epochOf = async (fake: FakeOrca): Promise<unknown> => {
  const reply = await fake.request('board.load')
  return isRecord(reply) ? reply.epoch : undefined
}

const caught = (pending: Promise<unknown>): Promise<unknown> =>
  pending.catch((error: unknown) => error)

afterEach(() => vi.restoreAllMocks())

describe('the requests the panel can make', () => {
  it('are the ones of the protocol and no others', () => {
    const fake = createFakeOrca()
    wire(fake.orca, fake.host.port, createFakeSystem().port)
    expect([...fake.handlers.keys()].sort()).toEqual([
      'board.command',
      'board.description.get',
      'board.description.set',
      'board.gitlab.import',
      'board.gitlab.search',
      'board.gitlab.settings',
      'board.load',
      'board.notices.dismiss',
      'board.pickTargets',
      'board.run.open'
    ])
  })

  it('wait for the board to load when they come before it has', async () => {
    const fake = createFakeOrca()
    const reading = fake.storage.holdNext('get', 'board')
    wire(fake.orca, fake.host.port, createFakeSystem().port)
    let answered = false
    const early = fake.request('board.load').then((reply) => {
      answered = true
      return reply
    })
    await tick()
    expect(answered).toBe(false)

    reading.release()
    expect(await early).toMatchObject({ readOnly: false, data: { revision: 0 } })
  })

  it('store a command, and tell the panel the new revision once it is stored', async () => {
    const fake = await started([])
    const revision = await revisionOf(fake)
    expect(fake.posts).toEqual([])

    const reply = await fake.request('board.command', {
      command: { type: 'card.add', columnId: 'col-todo', title: 'Plan the demo' }
    })
    const epoch = await epochOf(fake)
    expect(reply).toMatchObject({ ok: true, data: { revision: revision + 1 }, epoch })
    expect(fake.posts).toEqual([
      { event: 'board.changed', payload: { epoch, revision: revision + 1 } }
    ])
    expect(fake.storage.values.get('board')).toMatchObject({ revision: revision + 1 })
  })

  it('list what the rule editor can pick: git projects only, nothing from a list that failed', async () => {
    const fake = await started([])
    expect(await fake.request('board.pickTargets')).toMatchObject({
      workspaces: [{ id: 'ws-main' }, { id: 'ws-new-1' }],
      projects: [{ id: 'proj-app', name: 'app', hostId: 'local' }],
      agents: [],
      bots: [],
      failed: []
    })
  })
})

describe('a request that is not valid', () => {
  it.each([
    ['a field the request does not have', { command: {}, extra: true }],
    ['a revision, which the worker no longer asks for', { command: {}, clientRevision: 1 }],
    ['something that is not an object', 'text']
  ])('is refused as invalid_params, in words to read: %s', async (_label, input) => {
    const { request } = await started()
    const error = await caught(request('board.command', input))
    expect(error).toMatchObject({ code: 'invalid_params' })
    expect(error instanceof Error ? error.message : '').toMatch(/^[A-Z][^\n]*\.$/)
  })

  it('is refused when it takes no input and gets some, and when an id is not an id', async () => {
    const { request } = await started()
    await expect(request('board.load', { sneaky: true })).rejects.toMatchObject({
      code: 'invalid_params'
    })
    await expect(request('board.description.get', { cardId: '../x' })).rejects.toMatchObject({
      code: 'invalid_params'
    })
    await expect(
      request('board.description.set', { cardId: 'card-notes', text: 5, session: 'page-1', seq: 1 })
    ).rejects.toMatchObject({ code: 'invalid_params' })
    for (const input of [{ notice: 5 }, { notice: 'x', also: 1 }, undefined]) {
      await expect(request('board.notices.dismiss', input)).rejects.toMatchObject({
        code: 'invalid_params'
      })
    }
    expect(await request('board.notices.dismiss', { notice: 'Read.' })).toBeNull()
  })

  it('is refused above 64 KiB before anything reads it, and exactly 64 KiB is not', async () => {
    const { request, storage } = await started()
    const calls = storage.calls.length
    const base = JSON.stringify({
      cardId: 'card-notes',
      text: '',
      session: 'page-1',
      seq: 1
    }).length
    const inputOf = (bytes: number) => ({
      cardId: 'card-notes',
      text: 'x'.repeat(bytes - base),
      session: 'page-1',
      seq: 1
    })

    await expect(
      request('board.description.set', inputOf(MAX_INPUT_BYTES + 1))
    ).rejects.toMatchObject({
      code: 'invalid_params',
      message: expect.stringContaining('too large')
    })
    expect(storage.calls).toHaveLength(calls)

    // The size check lets it through; the store then refuses the text, in its own words.
    expect(await request('board.description.set', inputOf(MAX_INPUT_BYTES))).toMatchObject({
      ok: false,
      error: expect.stringContaining('too long')
    })
  })

  it('does not leak a stack when something unexpected goes wrong', async () => {
    const fake = await started()
    vi.spyOn(BoardService.prototype, 'pickTargets').mockRejectedValue(
      new Error('boom\n    at secret.ts:1:1')
    )
    const error = await caught(fake.request('board.pickTargets'))
    expect(error).toMatchObject({ code: 'action_failed', message: unexpected() })
    expect(fake.logs.join('\n')).toContain('secret.ts')
  })
})

describe('descriptions', () => {
  it('are read and written, and refused for a card that is not on the board', async () => {
    const { request } = await started()
    const set = { cardId: 'card-notes', text: 'Notes', session: 'page-1', seq: 1 }
    expect(await request('board.description.set', set)).toEqual({ ok: true, applied: true })
    expect(await request('board.description.get', { cardId: 'card-notes' })).toEqual({
      text: 'Notes'
    })
    expect(await request('board.description.set', { ...set, cardId: 'card-nope' })).toEqual({
      ok: false,
      error: 'Card not found.'
    })
    await expect(request('board.description.get', { cardId: 'card-nope' })).rejects.toMatchObject({
      code: 'action_failed',
      message: 'Card not found.'
    })
  })
})

describe('the saves of a description by a page that was reloaded', () => {
  const save = (session: string, seq: number, text: string) => ({
    cardId: 'card-notes',
    text,
    session,
    seq
  })

  it('are never ignored for what an earlier page counted, and an older save of one page is', async () => {
    const { request } = await started()
    await request('board.description.set', save('page-1', 40, 'Typed before the reload'))

    // The page is closed and opened again: a new session, counting from one.
    const first = await request('board.description.set', save('page-2', 1, 'Typed after'))
    expect(first).toEqual({ ok: true, applied: true })
    expect(await request('board.description.get', { cardId: 'card-notes' })).toEqual({
      text: 'Typed after'
    })

    expect(await request('board.description.set', save('page-2', 3, 'Newest'))).toEqual({
      ok: true,
      applied: true
    })
    expect(await request('board.description.set', save('page-2', 2, 'Older'))).toEqual({
      ok: true,
      applied: false
    })
    expect(await request('board.description.get', { cardId: 'card-notes' })).toEqual({
      text: 'Newest'
    })
  })
})

describe('what the panel is told about changes', () => {
  it('is the newest revision once a burst of changes has settled, and the last one is not lost', async () => {
    vi.useFakeTimers()
    try {
      const fake = await started([])
      const card = (title: string) => ({
        command: { type: 'card.add', columnId: 'col-todo', title }
      })
      for (const title of ['One', 'Two', 'Three', 'Four']) {
        await fake.request('board.command', card(title))
      }
      const epoch = await epochOf(fake)
      const posted = () => fake.posts.map((post) => post.payload)
      expect(posted()).toHaveLength(1)
      await vi.advanceTimersByTimeAsync(200)
      expect(posted()).toEqual([
        { epoch, revision: 2 },
        { epoch, revision: 5 }
      ])
    } finally {
      vi.useRealTimers()
    }
  })

  it('is flushed when the plugin stops', async () => {
    vi.useFakeTimers()
    try {
      const fake = await started([])
      for (const title of ['One', 'Two']) {
        await fake.request('board.command', {
          command: { type: 'card.add', columnId: 'col-todo', title }
        })
      }
      expect(fake.posts).toHaveLength(1)
      const epoch = await epochOf(fake)
      await fake.wired.stop()
      expect(fake.posts.at(-1)?.payload).toEqual({ epoch, revision: 3 })
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('what Orca tells the worker', () => {
  it('moves a run when its agent reports, and when its workspace goes away', async () => {
    const { host, request } = await started([inMain, inNew])
    host.emitStatus(statusEvent({ state: 'blocked', receivedAt: 5, terminalId: 'term-1' }))
    host.emitRemoved({ workspaceId: 'ws-new-1', kind: 'worktree', path: '/tmp/review' })
    await vi.waitFor(async () => {
      expect(await request('board.load')).toMatchObject({
        data: { runs: [{ state: 'needs-you' }, { state: 'unknown' }] }
      })
    })
  })

  it('stop being heard once the plugin is stopped', async () => {
    const fake = await started()
    await fake.wired.stop()
    expect(fake.handlers.size).toBe(0)

    const writes = fake.storage.writes().length
    fake.host.emitStatus(
      statusEvent({ state: 'done', outcome: 'success', receivedAt: 9, terminalId: 'term-1' })
    )
    await tick()
    expect(fake.storage.writes()).toHaveLength(writes)
    expect(fake.storage.values.get('board')).toMatchObject({ runs: [{ state: 'running' }] })
  })

  it('wait, when stopped, for a launch under way to be recorded', async () => {
    const fake = await started([])
    const launch = fake.host.holdNext('agentLaunch')
    await fake.request('board.command', {
      command: { type: 'card.move', cardId: 'card-notes', toColumnId: 'col-review', toIndex: 0 }
    })
    await tick()

    let stopped = false
    const stopping = fake.wired.stop().then(() => {
      stopped = true
    })
    await tick()
    expect(stopped).toBe(false)

    launch.release()
    await stopping
    expect(fake.storage.values.get('board')).toMatchObject({ runs: [{ state: 'running' }, {}] })
  })
})
