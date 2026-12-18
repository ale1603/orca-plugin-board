import { describe, expect, it } from 'vitest'
import { board, run } from '../shared/test-data'
import { statusEvent } from '../../test/fake-host'
import { FakeStorage } from '../../test/fake-storage'
import { createServiceHarness, moveToReview, page } from '../../test/service-harness'

const addCard = {
  type: 'card.add',
  columnId: 'col-todo',
  title: 'Plan the demo'
} as const

const live = run({ state: 'running', terminalId: 'term-1', workspaceId: 'ws-main' })

describe('a board saved by a newer version of the plugin', () => {
  // Cards, a rule and a live run, so there is plenty that could be written or started.
  const newer = () => new FakeStorage().seed('board', { ...board({ runs: [live] }), version: 99 })

  it('is not shown, says to update the plugin, and everything that would change it is refused', async () => {
    const storage = newer()
    const h = createServiceHarness({ storage })
    const loaded = await h.service.load()
    expect(loaded).toMatchObject({
      readOnly: true,
      newerVersion: true,
      notices: [expect.stringContaining('Update the plugin')]
    })
    // Nothing of the stored board is sent: it is not this version's to read.
    expect(loaded.data.cards).toEqual([])
    // Its reason cannot be dismissed.
    await h.service.dismissNotice(loaded.notices[0] ?? '')
    expect((await h.service.load()).notices).toEqual(loaded.notices)

    expect(await h.service.command({ command: addCard })).toMatchObject({
      ok: false,
      error: expect.stringContaining('newer version')
    })
    expect(await h.service.setDescription('card-notes', 'Notes', page(1))).toMatchObject({
      ok: false
    })
    await h.service.onAgentStatus(
      statusEvent({ state: 'done', outcome: 'success', receivedAt: 5, terminalId: 'term-1' })
    )
    await h.service.idle()

    expect(storage.writes()).toEqual([])
    expect(h.host.calls).toEqual([])
    expect(h.pushed).toEqual([])
    expect(storage.values.get('board')).toMatchObject({ version: 99, runs: [{ state: 'running' }] })
  })

  it('also refuses a move that would start agents', async () => {
    const storage = newer()
    const h = createServiceHarness({ storage })
    const reply = await h.send(moveToReview('card-notes'))
    expect(reply.ok).toBe(false)
    await h.service.idle()
    expect(h.host.calls).toEqual([])
  })
})

describe('a board that cannot be read', () => {
  it('fails to load, with the reason, until a later load can read it, and nothing was written meanwhile', async () => {
    const storage = new FakeStorage().seed('board', board())
    const h = createServiceHarness({ storage })
    storage.failReads()
    const reason = 'Could not read the saved board. Try again.'
    await expect(h.service.load()).rejects.toMatchObject({ code: 'action_failed', message: reason })
    expect((await h.send(addCard)).ok).toBe(false)
    expect(await h.service.setDescription('card-notes', 'Notes', page(1))).toMatchObject({
      ok: false,
      error: reason
    })
    expect(storage.writes()).toEqual([])
    expect(h.pushed).toEqual([])

    storage.failWhen = () => false
    const second = await h.service.load()
    expect(second).toMatchObject({ readOnly: false, notices: [] })
    expect(second.data.cards).toHaveLength(3)
    expect((await h.send(addCard)).ok).toBe(true)
  })
})

describe('a board that was damaged and is too large to keep a copy of', () => {
  it('is replaced all the same, and the notice says that no copy was kept', async () => {
    const storage = new FakeStorage().seed('board', { notes: 'x'.repeat(300_000) })
    const h = createServiceHarness({ storage })
    const loaded = await h.service.load()
    expect(loaded.readOnly).toBe(false)
    expect(loaded.notices).toEqual([expect.stringContaining('there was no room to keep a copy')])
    expect(loaded.notices[0]).not.toContain('board.corrupt')
  })
})

describe('a board that was damaged', () => {
  it('is replaced by a fresh one, with a notice that says where the copy is', async () => {
    const storage = new FakeStorage().seed('board', { version: 1, columns: 'oops' })
    const h = createServiceHarness({ storage })
    const loaded = await h.service.load()
    expect(loaded.readOnly).toBe(false)
    expect(loaded.notices).toEqual([expect.stringContaining('board.corrupt-')])
    expect(loaded.data.columns.map((column) => column.name)).toEqual([
      'Todo',
      'Doing',
      'Review',
      'Done'
    ])
    expect([...storage.values.keys()].some((key) => key.startsWith('board.corrupt-'))).toBe(true)
    expect((await h.send(addCard)).ok).toBe(true)
  })
})
