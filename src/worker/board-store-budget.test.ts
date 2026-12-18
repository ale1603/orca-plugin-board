import { describe, expect, it } from 'vitest'
import { BUDGETS, ORCA_STORAGE } from '../shared/limits'
import { card, run } from '../shared/test-data'
import type { BoardData } from '../shared/types'
import { boardOfBytes, emptyBoard, finishedRuns } from '../../test/big-board'
import { FakeStorage } from '../../test/fake-storage'
import { bytesOf, type SaveKind } from './board-budget'
import { parseBoard } from './board-parse'
import { BoardStore } from './board-store'

const SOFT = BUDGETS.boardSoft
const HARD = BUDGETS.boardHard
const MAX = ORCA_STORAGE.valueBytes

// A store that has loaded a board at revision 99, so every save is revision 100 and a board of a
// given size keeps that size.
async function open() {
  const storage = new FakeStorage().seed('board', { ...emptyBoard(), revision: 99 })
  const store = new BoardStore(storage)
  await store.load()
  return { storage, store }
}

const exactly = (bytes: number): BoardData => boardOfBytes(emptyBoard(), bytes)

describe('what a save may leave in storage', () => {
  it.each<[SaveKind, number]>([
    ['add', SOFT],
    ['edit', HARD],
    ['run', MAX]
  ])(
    '%s: a board of exactly the room is stored, one byte more is not, and nothing is written for it',
    async (kind, room) => {
      const { storage, store } = await open()
      expect(await store.save(exactly(room), kind)).toMatchObject({ ok: true })
      expect(storage.valueBytes('board')).toBe(room)

      const writes = storage.writes().length
      const refused = await store.save(exactly(room + 1), kind)
      expect(refused).toMatchObject({ ok: false })
      expect(storage.writes()).toHaveLength(writes)
      expect(storage.valueBytes('board')).toBe(room)
    }
  )

  it('keeps every stored board under what Orca takes for one value, whatever was asked', async () => {
    const { storage, store } = await open()
    for (const kind of ['add', 'edit', 'run'] as const) {
      for (const size of [SOFT - 1, HARD + 1, MAX, MAX + 1, MAX * 2]) {
        await store.save(exactly(size), kind)
        expect(storage.valueBytes('board')).toBeLessThanOrEqual(MAX)
      }
    }
  })

  it('stores a board that fits only once the oldest finished runs are gone, without them', async () => {
    const { storage, store } = await open()
    const cards = exactly(SOFT - 3_000)
    const cardId = cards.cards[0]?.id ?? ''
    const runs = finishedRuns(30, 150, cardId)
    expect(bytesOf({ ...cards, runs })).toBeGreaterThan(SOFT)

    const saved = await store.save({ ...cards, runs }, 'add')
    expect(saved).toMatchObject({ ok: true })
    const stored = parseBoard(storage.values.get('board'))
    const kept = stored.ok ? stored.data.runs : []
    expect(storage.valueBytes('board')).toBeLessThanOrEqual(SOFT)
    expect(kept.length).toBeGreaterThan(0)
    expect(kept.length).toBeLessThan(30)
    // The runs that stay are the newest ones.
    expect(kept.map((entry) => entry.attempt)).toEqual(
      Array.from({ length: kept.length }, (_, index) => 30 - kept.length + index)
    )
  })
})

describe('a board at its hard budget', () => {
  it('can still delete a card, and the deletion is saved', async () => {
    const { storage, store } = await open()
    const full = exactly(HARD)
    await store.save(full, 'edit')
    const fewer = { ...full, cards: full.cards.slice(1) }
    expect(await store.save(fewer, 'edit')).toMatchObject({ ok: true })
    expect(storage.valueBytes('board')).toBeLessThan(HARD)
  })

  it('can still record a run changing state, past the hard budget, with the history dropped first', async () => {
    const { storage, store } = await open()
    const full = exactly(HARD - 20)
    const launching = run({ id: 'run-live', state: 'launching', cardId: full.cards[0]?.id ?? '' })
    await store.save({ ...full, runs: [launching] }, 'edit')

    const started = {
      ...launching,
      state: 'running' as const,
      terminalId: 'term-1',
      workspaceId: `repo::/home/person/projects/${'a'.repeat(100)}`
    }
    expect(await store.save({ ...full, runs: [started] }, 'edit')).toMatchObject({ ok: false })
    expect(await store.save({ ...full, runs: [started] }, 'run')).toMatchObject({ ok: true })
    expect(storage.valueBytes('board')).toBeGreaterThan(HARD)
    expect(storage.valueBytes('board')).toBeLessThanOrEqual(MAX)
  })

  it('is no longer a board that can grow: an add is refused until something is deleted', async () => {
    const { store } = await open()
    const full = exactly(HARD)
    await store.save(full, 'edit')
    const more = {
      ...full,
      cards: [...full.cards, card({ id: 'card-one-more', columnId: 'col-todo' })]
    }
    expect(await store.save(more, 'add')).toMatchObject({
      ok: false,
      error: expect.stringContaining('The board is full')
    })
    const fewer = { ...more, cards: more.cards.slice(60) }
    expect(await store.save(fewer, 'add')).toMatchObject({ ok: true })
  })
})

describe('the copy of a damaged board', () => {
  it('is kept once: a second damaged board replaces the first copy', async () => {
    const storage = new FakeStorage().seed('board', 'garbage')
    await new BoardStore(storage, { now: () => 10 }).load()
    storage.seed('board', { nope: true })
    await new BoardStore(storage, { now: () => 20 }).load()
    const copies = [...storage.values.keys()].filter((key) => key.startsWith('board.corrupt-'))
    expect(copies).toEqual(['board.corrupt-20'])
    expect(storage.values.get('board.corrupt-20')).toEqual({ nope: true })
  })

  it('keeps the older copy when the new one cannot be written', async () => {
    const storage = new FakeStorage().seed('board', 'garbage')
    await new BoardStore(storage, { now: () => 10 }).load()
    storage.seed('board', 'more garbage')
    storage.failNthWrite(1)
    expect(await new BoardStore(storage, { now: () => 20 }).load()).toMatchObject({ ok: false })
    expect(storage.values.get('board.corrupt-10')).toBe('garbage')
  })

  it('is left out, with a notice, when Orca says the whole store has no room for it', async () => {
    const damaged = { notes: 'x'.repeat(200_000) }
    const storage = new FakeStorage().seed('board', damaged)
    // Nearly 5 MiB of other values in the store.
    for (let index = 0; index < 19; index += 1) {
      storage.seed(`other-${index}`, 'y'.repeat(MAX - 200))
    }
    const result = await new BoardStore(storage, { now: () => 5 }).load()
    expect(result).toMatchObject({ ok: true, notice: { kind: 'recovered' } })
    expect(result.ok && result.notice).not.toHaveProperty('backupKey')
    expect(storage.values.get('board')).toMatchObject({ version: 1 })
  })

  it('is left out, with a notice that says so, when it would not fit in storage', async () => {
    const tooBig = { notes: 'x'.repeat(MAX) }
    const storage = new FakeStorage().seed('board', tooBig)
    const result = await new BoardStore(storage, { now: () => 5 }).load()
    expect(result).toMatchObject({ ok: true, readOnly: false, notice: { kind: 'recovered' } })
    expect(result.ok && result.notice).not.toHaveProperty('backupKey')
    expect([...storage.values.keys()].filter((key) => key.startsWith('board.corrupt-'))).toEqual([])
    expect(storage.values.get('board')).toMatchObject({ version: 1, revision: 1 })
  })
})
