import { describe, expect, it, vi } from 'vitest'
import { BUDGETS, LIMITS, ORCA_STORAGE } from '../shared/limits'
import { card, run } from '../shared/test-data'
import { CJK_TITLE, boardOfBytes, emptyBoard } from '../../test/big-board'
import { createFakeHost, statusEvent } from '../../test/fake-host'
import { FakeStorage } from '../../test/fake-storage'
import {
  createServiceHarness,
  moveToReview,
  page,
  singleRuleBoard
} from '../../test/service-harness'
import { bytesOf } from './board-budget'
import { parseBoard } from './board-parse'

const SOFT = BUDGETS.boardSoft
const HARD = BUDGETS.boardHard

const FULL = 'The board is full'

const failedWrites = (storage: FakeStorage) => storage.calls.filter((call) => call.failed)

// The board as stored, as the parser reads it back: what a restart would see.
function stored(storage: FakeStorage) {
  const parsed = parseBoard(storage.values.get('board'))
  if (!parsed.ok) {
    throw new Error(parsed.error)
  }
  return parsed.data
}

describe('a board that keeps growing', () => {
  it('takes cards of the longest title until the budget is spent, then refuses, and can still be cleaned up', async () => {
    // Most of the cards are there already; the last few before the budget go through the
    // service (each command writes the whole board, so adding them all took seconds).
    const one = card({ id: 'card-seed-000', title: CJK_TITLE, columnId: 'col-todo' })
    const room = Math.floor((SOFT - bytesOf(emptyBoard())) / (bytesOf(one) + 1))
    const seeded = Array.from({ length: room - 5 }, (_, index) =>
      card({
        id: `card-seed-${String(index).padStart(3, '0')}`,
        title: CJK_TITLE,
        columnId: 'col-todo'
      })
    )
    const h = createServiceHarness({ data: { ...emptyBoard(), cards: seeded } })
    let accepted = 0
    let refusal = ''
    for (let count = seeded.length; count < LIMITS.cards; count += 1) {
      const reply = await h.send({ type: 'card.add', columnId: 'col-todo', title: CJK_TITLE })
      if (!reply.ok) {
        refusal = reply.error
        break
      }
      accepted += 1
    }
    // The titles alone are about a kilobyte each: far fewer than the card limit fit.
    expect(accepted).toBeGreaterThan(0)
    expect(seeded.length + accepted).toBeGreaterThan(150)
    expect(seeded.length + accepted).toBeLessThan(LIMITS.cards)
    expect(refusal).toContain(FULL)
    expect(h.storage.valueBytes('board')).toBeLessThanOrEqual(SOFT)

    // Deleting always works, and makes room again; a rename may use the room up to the hard budget.
    const first = (await h.data()).cards[0]
    expect((await h.send({ type: 'card.delete', cardId: first?.id ?? '' })).ok).toBe(true)
    expect((await h.send({ type: 'card.add', columnId: 'col-todo', title: CJK_TITLE })).ok).toBe(
      true
    )
    expect((await h.send({ type: 'card.add', columnId: 'col-todo', title: CJK_TITLE })).ok).toBe(
      false
    )

    expect(failedWrites(h.storage)).toEqual([])
    expect(h.logs).toEqual([])
    // A restart reads the same board, without a notice.
    const next = createServiceHarness({ storage: h.storage })
    expect(await next.service.load()).toMatchObject({ readOnly: false, notices: [] })
  })

  it('takes rules with the longest prompt until the budget is spent, however many columns there are', async () => {
    const h = createServiceHarness({ data: emptyBoard() })
    const prompt = '界'.repeat(LIMITS.prompt)
    const target = { mode: 'existing', workspaceId: 'ws-main' } as const
    let columnIds = (await h.data()).columns.map((column) => column.id)
    let rules = 0
    let refusal = ''
    for (let guard = 0; guard < 600 && refusal === ''; guard += 1) {
      const columnId = columnIds[Math.floor(rules / LIMITS.rulesPerColumn)]
      if (columnId === undefined) {
        const added = await h.send({ type: 'column.add', name: `Column ${columnIds.length}` })
        columnIds = added.data.columns.map((column) => column.id)
        continue
      }
      const reply = await h.send({
        type: 'rule.add',
        columnId,
        name: `Rule ${rules}`,
        agent: 'claude',
        prompt,
        target
      })
      if (reply.ok) {
        rules += 1
      } else {
        refusal = reply.error
      }
    }
    expect(refusal).toContain(FULL)
    expect(rules).toBeGreaterThan(10)
    expect(rules).toBeLessThan(LIMITS.columns * LIMITS.rulesPerColumn)
    expect(h.storage.valueBytes('board')).toBeLessThanOrEqual(SOFT)
    expect(failedWrites(h.storage)).toEqual([])
  })
})

describe('queued runs', () => {
  it('stop at the limit, and a move that would pass it is refused until one is dismissed', async () => {
    // Cards 0..limit-1 were moved into Review already, each with its run queued (moving them one
    // by one through the service took seconds); the last cards wait in Todo.
    const moved = LIMITS.queuedRuns
    const cards = Array.from({ length: moved + 5 }, (_, index) =>
      card({
        id: `card-${index}`,
        title: `Task ${index}`,
        columnId: index < moved ? 'col-review' : 'col-todo'
      })
    )
    const runs = cards
      .slice(0, moved)
      .map((entry, index) => run({ id: `run-q-${index}`, cardId: entry.id, createdAt: index }))
    const h = createServiceHarness({ data: { ...singleRuleBoard(), cards, runs } })
    h.host.holdNext('agentLaunch') // the first run launches and never answers: the rule stays busy
    const queued = () => h.runs().then((all) => all.filter((entry) => entry.state === 'queued'))
    // The first run is in flight; the rest queue behind it, and one more move fills the queue.
    await vi.waitFor(async () => expect(await queued()).toHaveLength(moved - 1))
    expect((await h.send(moveToReview(`card-${moved}`))).ok).toBe(true)
    expect(await queued()).toHaveLength(LIMITS.queuedRuns)

    const refused = await h.send(moveToReview(`card-${LIMITS.queuedRuns + 1}`))
    expect(refused).toMatchObject({
      ok: false,
      error: 'Too many queued runs; dismiss some or wait.'
    })
    const [oldest] = await queued()
    expect((await h.send({ type: 'run.dismiss', runId: oldest?.id ?? '' })).ok).toBe(true)
    expect((await h.send(moveToReview(`card-${LIMITS.queuedRuns + 1}`))).ok).toBe(true)
    expect(failedWrites(h.storage)).toEqual([])
  })
})

describe('a board full of history', () => {
  it('drops the oldest finished runs, and only as many as it must, when a run ends', async () => {
    const host = createFakeHost()
    host.setAgents('ws-main', [{ terminalId: 'term-1', agent: 'claude', state: 'working' }])
    const cards = boardOfBytes(emptyBoard(), SOFT - 10_000)
    const old = Array.from({ length: 90 }, (_, index) =>
      run({
        id: `old-${index}`,
        cardId: `card-fill-${index + 1}`,
        attempt: index,
        state: 'failed',
        message: '界'.repeat(190)
      })
    )
    // Marked as reported, so the check at start finds nothing to store.
    const live = run({
      id: 'live',
      cardId: 'card-fill-1',
      state: 'running',
      terminalId: 'term-1',
      reported: true
    })
    const data = { ...cards, runs: [...old, { ...live, workspaceId: 'ws-main' }] }
    const h = createServiceHarness({ data, host })
    expect((await h.runs()).length).toBe(old.length + 1)

    await h.service.onAgentStatus(
      statusEvent({ state: 'done', outcome: 'success', receivedAt: 5, terminalId: 'term-1' })
    )
    const runs = await h.runs()
    expect(h.storage.valueBytes('board')).toBeLessThanOrEqual(SOFT)
    expect(runs.length).toBeLessThan(old.length + 1)
    expect(runs.length).toBeGreaterThan(1)
    expect(runs.at(-1)).toMatchObject({ id: 'live', state: 'done' })
    // What is left is the newest of the history.
    expect(runs.slice(0, -1).map((entry) => entry.attempt)).toEqual(
      Array.from({ length: runs.length - 1 }, (_, index) => old.length - (runs.length - 1) + index)
    )
    expect(failedWrites(h.storage)).toEqual([])
  })

  it('keeps recording what the agents do on a board at its hard budget, and still lets cards go', async () => {
    const queued = run({ id: 'queued-run', cardId: 'card-notes', state: 'queued' })
    const base = {
      ...singleRuleBoard(),
      cards: [card({ id: 'card-notes', columnId: 'col-review' })]
    }
    const h = createServiceHarness({
      data: boardOfBytes({ ...base, runs: [queued], revision: 100 }, HARD - 30)
    })
    await h.service.start()
    await h.service.idle()
    // The run was started and recorded as running although that took the board past the budget.
    expect((await h.runs())[0]).toMatchObject({ state: 'running', terminalId: 'term-1' })
    expect(h.storage.valueBytes('board')).toBeGreaterThan(HARD)
    expect(h.storage.valueBytes('board')).toBeLessThanOrEqual(ORCA_STORAGE.valueBytes)

    await h.service.onAgentStatus(
      statusEvent({ state: 'blocked', receivedAt: 5, terminalId: 'term-1' })
    )
    expect((await h.runs())[0]?.state).toBe('needs-you')

    const add = await h.send({ type: 'card.add', columnId: 'col-todo', title: 'One more' })
    expect(add).toMatchObject({ ok: false, error: expect.stringContaining(FULL) })
    const gone = await h.send({ type: 'card.delete', cardId: 'card-fill-1' })
    expect(gone.ok).toBe(true)
    expect(failedWrites(h.storage)).toEqual([])
  })
})

describe('what the budget lets through on a full board', () => {
  // Review has a rule, so moving a card there queues a run; Todo and Doing have none.
  const fullBoard = (bytes: number) => {
    const data = singleRuleBoard()
    return boardOfBytes({ ...data, cards: [card({ id: 'card-notes' })], revision: 100 }, bytes)
  }

  it('refuses a move that would queue a run, since that adds to the board, but not one that queues none', async () => {
    const h = createServiceHarness({ data: fullBoard(SOFT + 500) })
    const queuing = await h.send(moveToReview('card-notes'))
    expect(queuing).toMatchObject({ ok: false, error: expect.stringContaining(FULL) })
    const plain = await h.send({
      type: 'card.move',
      cardId: 'card-notes',
      toColumnId: 'col-doing',
      toIndex: 0
    })
    expect(plain.ok).toBe(true)
  })

  it('lets a run be dismissed at the hard budget, and the board ends smaller', async () => {
    const queued = run({ id: 'queued-run', cardId: 'card-notes', state: 'queued' })
    const base = singleRuleBoard()
    const data = boardOfBytes(
      { ...base, cards: [card({ id: 'card-notes', columnId: 'col-review' })], runs: [queued] },
      HARD
    )
    const h = createServiceHarness({ data, host: createFakeHost() })
    const dismissed = await h.send({ type: 'run.dismiss', runId: 'queued-run' })
    expect(dismissed.ok).toBe(true)
    expect(h.storage.valueBytes('board')).toBeLessThan(HARD)
  })
})

describe('descriptions on a store that is nearly full', () => {
  it('start over it, tally what is there, and refuse to grow past the budget', async () => {
    const storage = new FakeStorage()
    const data = boardOfBytes(emptyBoard(), HARD - 1_000)
    storage.seed('board', data)
    const fits = Math.floor(BUDGETS.descriptions / (LIMITS.description + 11))
    const text = 'x'.repeat(LIMITS.description)
    for (const entry of data.cards.slice(0, fits)) {
      storage.seed(`desc:${entry.id}`, { text })
    }
    const h = createServiceHarness({ storage })
    expect(await h.service.load()).toMatchObject({ readOnly: false, notices: [] })

    const spare = data.cards.at(fits)?.id ?? ''
    const refused = await h.service.setDescription(spare, text, page(1))
    expect(refused).toMatchObject({ ok: false, error: expect.stringContaining('no room') })
    // A card with a description gets a shorter one, and the freed room is usable.
    const first = data.cards[0]?.id ?? ''
    expect(await h.service.setDescription(first, 'short', page(1))).toMatchObject({ ok: true })
    expect(await h.service.setDescription(spare, text, page(1))).toMatchObject({ ok: true })

    expect(storage.totalBytes()).toBeLessThanOrEqual(ORCA_STORAGE.totalBytes)
    expect(failedWrites(storage)).toEqual([])
    expect(stored(storage).cards).toHaveLength(data.cards.length)
  })
})
