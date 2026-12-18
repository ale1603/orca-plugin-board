import { describe, expect, it } from 'vitest'
import { FakeStorage } from '../../test/fake-storage'
import { applied, board, card, run } from '../shared/test-data'
import type { BoardData } from '../shared/types'
import type { Migrations } from './board-migrate'
import { parseBoard } from './board-parse'
import { BoardStore, defaultBoard, type StoreOptions } from './board-store'

const open = (storage: FakeStorage, options?: StoreOptions) => new BoardStore(storage, options)

// A store over empty storage that has loaded.
async function loaded(storage = new FakeStorage(), options?: StoreOptions) {
  const store = open(storage, options)
  await store.load()
  return store
}

async function saved(store: BoardStore, data: BoardData): Promise<BoardData> {
  const result = await store.save(data)
  if (!result.ok) {
    throw new Error(result.error)
  }
  return result.data
}

describe('the default board', () => {
  it('has Todo, Doing, Review and Done, no cards, no runs, revision 0', () => {
    const data = defaultBoard()
    expect(data.columns.map((column) => column.name)).toEqual(['Todo', 'Doing', 'Review', 'Done'])
    expect(data).toMatchObject({ version: 1, revision: 0, cards: [], runs: [] })
  })

  it('passes the parser, so its ids are valid', () => {
    expect(parseBoard(defaultBoard())).toMatchObject({ ok: true, droppedRuns: 0 })
  })
})

describe('load and save', () => {
  it('starts with the default board and writes nothing when nothing is saved', async () => {
    const storage = new FakeStorage()
    const result = await open(storage).load()
    expect(result).toEqual({ ok: true, data: defaultBoard(), readOnly: false })
    expect(storage.writes()).toEqual([])
  })

  it('reads a key the host reports as undefined the same as a missing one', async () => {
    const storage = Object.assign(new FakeStorage(), { get: async () => undefined })
    expect(await open(storage).load()).toEqual({ ok: true, data: defaultBoard(), readOnly: false })
    expect(storage.writes()).toEqual([])
  })

  it('gives back what was saved, to a new store over the same storage', async () => {
    const storage = new FakeStorage()
    const first = await loaded(storage)
    const data = await saved(
      first,
      board({ runs: [run({ state: 'failed', message: 'Stopped.' })] })
    )
    expect(await open(storage).load()).toEqual({ ok: true, data, readOnly: false })
  })

  it('counts revisions from the last write, whatever revision the data carries', async () => {
    const store = await loaded()
    expect((await saved(store, board({ revision: 99 }))).revision).toBe(1)
    expect((await saved(store, board({ revision: 0 }))).revision).toBe(2)
  })

  it('continues from the stored revision after a restart', async () => {
    const storage = new FakeStorage()
    await saved(await loaded(storage), board())
    const again = await loaded(storage)
    expect((await saved(again, board())).revision).toBe(2)
  })

  it('writes the board once per save, under one key', async () => {
    const storage = new FakeStorage()
    await saved(await loaded(storage), board())
    expect(storage.writes()).toMatchObject([{ op: 'set', key: 'board' }])
  })

  it('refuses a board that would not load again, and writes nothing', async () => {
    const storage = new FakeStorage()
    const store = await loaded(storage)
    const result = await store.save(board({ cards: [card({ columnId: 'col-gone' })] }))
    expect(result).toEqual({ ok: false, error: expect.stringContaining('not valid') })
    expect(storage.writes()).toEqual([])
  })

  it('refuses to write before the board was loaded', async () => {
    const storage = new FakeStorage()
    const store = open(storage)
    expect(await store.save(board())).toEqual({ ok: false, error: expect.any(String) })
    expect(storage.writes()).toEqual([])
  })
})

describe('a write that fails', () => {
  it('returns a readable error, keeps the previous board and does not use up a revision', async () => {
    const storage = new FakeStorage()
    const store = await loaded(storage)
    const first = await saved(store, board())
    storage.failNthWrite(1)
    const failed = await store.save(board({ cards: [] }))
    expect(failed).toEqual({
      ok: false,
      error: 'Could not save the board. Try again.',
      detail: 'The storage rejected the call.'
    })
    expect(await open(storage).load()).toEqual({ ok: true, data: first, readOnly: false })
    expect((await saved(store, board())).revision).toBe(2)
  })
})

describe('a board that cannot be read', () => {
  it('fails readably, writes nothing and refuses saves until a load works', async () => {
    const storage = new FakeStorage().seed('board', board())
    storage.failReads()
    const store = open(storage)
    expect(await store.load()).toMatchObject({
      ok: false,
      error: 'Could not read the saved board. Try again.'
    })
    expect(await store.save(board())).toMatchObject({ ok: false })
    expect(storage.writes()).toEqual([])
    storage.failWhen = () => false
    expect(await store.load()).toMatchObject({ ok: true })
    expect(await store.save(board())).toMatchObject({ ok: true })
  })
})

describe('a board saved by a newer version', () => {
  const future = { version: 2, revision: 7, spaces: [{ id: 's1' }] }

  it('opens read-only on the default board and never writes, descriptions included', async () => {
    const storage = new FakeStorage().seed('board', future).seed('desc:card-notes', {
      text: 'Keep me',
      seq: 3
    })
    const store = open(storage)
    expect(await store.load()).toEqual({
      ok: true,
      data: defaultBoard(),
      readOnly: true,
      notice: { kind: 'newer-version', version: 2 }
    })
    expect(store.readOnly).toBe(true)
    expect(await store.save(board())).toMatchObject({ ok: false })
    expect(
      await store.setDescription('card-notes', 'Changed', { session: 's', seq: 9 })
    ).toMatchObject({ ok: false })
    expect(await store.deleteDescription('card-notes')).toMatchObject({ ok: false })
    expect(await store.scanDescriptions(board())).toMatchObject({ ok: false })
    expect(storage.writes()).toEqual([])
    expect(storage.values.get('board')).toEqual(future)
    expect(storage.values.get('desc:card-notes')).toEqual({ text: 'Keep me', seq: 3 })
    expect(await store.getDescription('card-notes')).toMatchObject({ text: 'Keep me' })
  })
})

describe('a damaged board', () => {
  const damage: [string, unknown][] = [
    ['text', 'garbage'],
    ['no version', { revision: 1, columns: [], cards: [], runs: [] }],
    ['a fractional version', { ...board(), version: 1.5 }],
    ['a card in a missing column', { ...board(), cards: [card({ columnId: 'col-gone' })] }],
    ['a version that has no migration', { ...board(), version: 0 }]
  ]

  it.each(damage)('%s: kept aside, then a new board starts', async (_name, raw) => {
    const storage = new FakeStorage().seed('board', raw)
    const store = open(storage, { now: () => 1234 })
    const result = await store.load()
    expect(result).toMatchObject({
      ok: true,
      readOnly: false,
      notice: { kind: 'recovered', backupKey: 'board.corrupt-1234', reason: expect.any(String) }
    })
    expect(storage.values.get('board.corrupt-1234')).toEqual(raw)
    expect(result.ok && result.data).toEqual({ ...defaultBoard(), revision: 1 })
    expect(await open(storage).load()).toEqual({
      ok: true,
      data: { ...defaultBoard(), revision: 1 },
      readOnly: false
    })
  })

  it('writes the copy before the new board', async () => {
    const storage = new FakeStorage().seed('board', 'garbage')
    await open(storage, { now: () => 55 }).load()
    expect(storage.writes().map((call) => [call.op, call.key])).toEqual([
      ['set', 'board.corrupt-55'],
      ['set', 'board']
    ])
  })

  it('replaces nothing when the copy cannot be written', async () => {
    const storage = new FakeStorage().seed('board', 'garbage')
    storage.failNthWrite(1)
    const store = open(storage)
    expect(await store.load()).toMatchObject({
      ok: false,
      error: 'Could not keep a copy of the damaged board. Try again.'
    })
    expect(storage.values.get('board')).toBe('garbage')
    expect(storage.writes()).toHaveLength(1)
    expect(await store.save(board())).toMatchObject({ ok: false })
    expect(storage.writes()).toHaveLength(1)
  })

  it('still returns a usable board when only the new board could not be written', async () => {
    const storage = new FakeStorage().seed('board', 'garbage')
    const store = open(storage, { now: () => 8 })
    storage.failNthWrite(2)
    expect(await store.load()).toMatchObject({
      ok: true,
      data: defaultBoard(),
      readOnly: false,
      notice: { kind: 'recovered', backupKey: 'board.corrupt-8' }
    })
    expect(storage.values.get('board.corrupt-8')).toBe('garbage')
    expect(storage.values.get('board')).toBe('garbage')
    expect((await saved(store, board())).revision).toBe(1)
  })

  it('keeps the descriptions of the replaced board this session, and prunes them after', async () => {
    const storage = new FakeStorage().seed('board', 'garbage').seed('desc:card-old', {
      text: 'Old notes',
      seq: 1
    })
    const store = open(storage)
    await store.load()
    expect(await store.scanDescriptions(defaultBoard())).toEqual({ ok: true, removed: 0 })
    expect(storage.values.has('desc:card-old')).toBe(true)
    const next = await loaded(storage)
    expect(await next.scanDescriptions(defaultBoard())).toEqual({ ok: true, removed: 1 })
  })
})

describe('migrations', () => {
  // A made-up version 0 that called the cards "items".
  const migrations: Migrations = {
    0: ({ items, ...rest }) => ({ ...rest, version: 1, cards: items }),
    1: (stored) => stored
  }
  const old = (data: BoardData) => ({
    version: 0,
    revision: 4,
    columns: data.columns,
    items: data.cards,
    runs: data.runs
  })

  it('upgrades an older board through the table', async () => {
    const data = board()
    const storage = new FakeStorage().seed('board', old(data))
    expect(await open(storage, { migrations }).load()).toEqual({
      ok: true,
      data: { ...data, revision: 4 },
      readOnly: false
    })
    expect(storage.writes()).toEqual([])
  })

  it('treats a failing migration as damage', async () => {
    const boom: Migrations = {
      0: () => {
        throw new Error('boom')
      }
    }
    const storage = new FakeStorage().seed('board', old(board()))
    const result = await open(storage, { migrations: boom, now: () => 1 }).load()
    expect(result).toMatchObject({
      ok: true,
      notice: { kind: 'recovered', reason: expect.stringContaining('boom') }
    })
    expect(storage.values.get('board.corrupt-1')).toEqual(old(board()))
  })

  it('treats a migration that does not produce the current version as damage', async () => {
    const lazy: Migrations = { 0: (stored) => stored }
    const storage = new FakeStorage().seed('board', old(board()))
    const result = await open(storage, { migrations: lazy }).load()
    expect(result).toMatchObject({ ok: true, notice: { kind: 'recovered' } })
  })
})

describe('runs the domain leaves behind', () => {
  // A card moved into Review queues two runs; one is running, the other done.
  function started(): BoardData {
    const move = { type: 'card.move', cardId: 'card-notes', toColumnId: 'col-review', toIndex: 0 }
    const moved = applied(board(), move).data
    return {
      ...moved,
      runs: moved.runs.map((entry, i) => ({ ...entry, state: i ? 'done' : 'running' }))
    }
  }

  // How many of the two runs the domain itself keeps. A card with a run in progress cannot be
  // deleted, so the running run always keeps its card.
  it.each([
    [
      'column.delete with its cards moved',
      { type: 'column.delete', columnId: 'col-review', moveCardsTo: 'col-done' },
      2
    ],
    ['rule.delete', { type: 'rule.delete', ruleId: 'rule-review' }, 2]
  ])('%s: the board saves, loads back whole and shows no notice', async (_name, command, kept) => {
    const storage = new FakeStorage()
    const store = await loaded(storage)
    const data = await saved(store, applied(started(), command).data)
    expect(data.runs).toHaveLength(kept)
    expect(data.runs.map((entry) => entry.state)).toContain('running')
    expect(await open(storage).load()).toEqual({ ok: true, data, readOnly: false })
  })

  it('drops queued runs of a card or column that is gone, and says how many', async () => {
    const runs = [run(), run({ id: 'run-2', attempt: 1, cardId: 'card-gone' })]
    const storage = new FakeStorage().seed('board', board({ runs }))
    expect(await open(storage).load()).toEqual({
      ok: true,
      data: board({ runs: runs.slice(0, 1) }),
      readOnly: false,
      notice: { kind: 'runs-dropped', count: 1 }
    })
    expect(storage.writes()).toEqual([])
  })
})
