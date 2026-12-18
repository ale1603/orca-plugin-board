import { describe, expect, it } from 'vitest'
import type { CommandReply } from '../shared/protocol'
import { board } from '../shared/test-data'
import { statusEvent } from '../../test/fake-host'
import { FakeStorage } from '../../test/fake-storage'
import {
  createServiceHarness,
  moveToReview,
  singleRuleBoard,
  page
} from '../../test/service-harness'

const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

// Storage whose `board` writes take a while, and that remembers how many were under way at once
// and which revisions were written, in order.
class SlowStorage extends FakeStorage {
  active = 0
  mostAtOnce = 0
  readonly revisions: number[] = []

  override async set(key: string, value: unknown): Promise<void> {
    if (key !== 'board') {
      return super.set(key, value)
    }
    this.active += 1
    this.mostAtOnce = Math.max(this.mostAtOnce, this.active)
    try {
      await new Promise((resolve) => setTimeout(resolve, 2))
      await super.set(key, value)
      this.revisions.push(JSON.parse(JSON.stringify(value)).revision)
    } finally {
      this.active -= 1
    }
  }
}

const boardWrites = (storage: FakeStorage) =>
  storage.calls.filter((call) => call.op === 'set' && call.key === 'board')

describe('a command from the panel', () => {
  it('is applied to the board as it is when it arrives, whatever the panel saw before', async () => {
    const h = createServiceHarness({ data: board() })
    const seen = await h.data()
    await h.send({ type: 'card.add', columnId: 'col-todo', title: 'Plan the demo' })

    const reply = await h.send({ type: 'card.delete', cardId: 'card-notes' })
    expect(reply.ok).toBe(true)
    expect(reply.data.cards.map((card) => card.title)).toEqual([
      'Fix the flaky login test',
      'Update the install guide',
      'Plan the demo'
    ])
    expect(reply.data.revision).toBe(seen.revision + 2)
  })

  it('is applied, stored and answered with the new board', async () => {
    const h = createServiceHarness({ data: board() })
    const reply = await h.send({ type: 'card.add', columnId: 'col-doing', title: 'Plan the demo' })
    expect(reply.ok).toBe(true)
    const stored = h.storage.values.get('board')
    expect(stored).toEqual(reply.data)
    expect(reply.data.cards.at(-1)).toMatchObject({ title: 'Plan the demo', columnId: 'col-doing' })
  })

  it('is refused with its reason, unchanged and unannounced, when it is not valid', async () => {
    const h = createServiceHarness({ data: board() })
    const before = await h.data()
    const reply = await h.send({ type: 'card.rename', cardId: 'card-nope', title: 'Plan' })
    expect(reply).toMatchObject({ ok: false, error: 'Card not found.', data: before })
    const junk = await h.service.command({ command: { type: 'nope' } })
    expect(junk).toMatchObject({ ok: false, error: 'Unknown command.' })
    expect(boardWrites(h.storage)).toHaveLength(0)
    expect(h.pushed).toEqual([])
  })

  it('is refused with the storage error, and the next one still works, when the write fails', async () => {
    const h = createServiceHarness({ data: board() })
    await h.service.start()
    h.storage.failNthWrite(1)
    const failed = await h.send({ type: 'card.add', columnId: 'col-todo', title: 'Plan the demo' })
    expect(failed).toMatchObject({ ok: false })
    expect(failed.ok ? '' : failed.error).toContain('Could not save the board')
    expect(failed.data.cards).toHaveLength(3)
    expect(h.pushed).toEqual([])

    const retry = await h.send({ type: 'card.add', columnId: 'col-todo', title: 'Plan the demo' })
    expect(retry.ok).toBe(true)
    expect(retry.data.revision).toBe(failed.data.revision + 1)
  })
})

describe('changes that come in together', () => {
  it('never save at once, and none is lost', async () => {
    const storage = new SlowStorage()
    const h = createServiceHarness({ data: singleRuleBoard(), storage })
    const hold = h.host.holdNext('agentLaunch')
    await h.send(moveToReview('card-notes'))
    await tick()

    // Commands, events, loads, description writes and a second launch, all at once.
    const adds: Promise<CommandReply>[] = []
    const work: Promise<unknown>[] = []
    for (let index = 0; index < 8; index += 1) {
      const add = h.send({ type: 'card.add', columnId: 'col-todo', title: `Task ${index}` })
      adds.push(add)
      work.push(add)
      work.push(
        h.service.onAgentStatus(
          statusEvent({
            state: index % 2 === 0 ? 'blocked' : 'working',
            receivedAt: 10 + index,
            terminalId: 'term-1'
          })
        )
      )
      work.push(h.service.load(), h.service.setDescription('card-login', `v${index}`, page(index)))
    }
    work.push(h.send(moveToReview('card-login')))
    hold.release()
    await Promise.all(work)
    await h.service.idle()

    expect(storage.mostAtOnce).toBe(1)
    // Revisions are written in order, one after another, with none skipped or repeated.
    const first = storage.revisions[0] ?? 0
    expect(storage.revisions).toEqual(storage.revisions.map((_, index) => first + index))

    // Every command is applied, one after the other, to the board the one before left.
    const replies = await Promise.all(adds)
    expect(replies.every((reply) => reply.ok)).toBe(true)
    const data = await h.data()
    expect(data.cards.filter((card) => card.title.startsWith('Task'))).toHaveLength(8)
    expect(data.revision).toBe(storage.revisions.at(-1))
    expect(storage.values.get('board')).toEqual(data)
    // The last event decided the run's state, whichever way the work interleaved.
    expect((await h.runOf('card-notes', 'rule-review'))?.state).toBe('running')
    expect(h.pushed.at(-1)).toBe(data.revision)
  })

  it('several commands at once are all applied, in the order they came', async () => {
    const h = createServiceHarness({ data: board() })
    const replies = await Promise.all(
      [1, 2, 3, 4].map((index) =>
        h.service.command({
          command: { type: 'card.add', columnId: 'col-todo', title: `Task ${index}` }
        })
      )
    )
    expect(replies.every((reply) => reply.ok)).toBe(true)
    const added = (await h.data()).cards.slice(3).map((card) => card.title)
    expect(added).toEqual(['Task 1', 'Task 2', 'Task 3', 'Task 4'])
  })
})

describe('what the panel is told', () => {
  it('hears of every stored change and of nothing else', async () => {
    const h = createServiceHarness({ data: singleRuleBoard() })
    await h.service.load()
    expect(h.pushed).toEqual([])

    await h.send(moveToReview('card-notes'))
    await h.service.idle()
    const afterLaunch = [...h.pushed]
    const running = statusEvent({ state: 'working', receivedAt: 50, terminalId: 'term-1' })
    // Orca's first word on the terminal is stored: from then on its absence counts.
    await h.service.onAgentStatus(running)
    expect(h.pushed).toHaveLength(afterLaunch.length + 1)
    const afterReport = [...h.pushed]
    // Nothing changes: the run is running and marked already, and the event repeats an older one.
    await h.service.onAgentStatus(running)
    await h.service.onAgentStatus(
      statusEvent({ state: 'working', receivedAt: 40, terminalId: 'term-1' })
    )
    await h.service.onAgentStatus(
      statusEvent({ state: 'done', receivedAt: 60, terminalId: 'term-7' })
    )
    expect(h.pushed).toEqual(afterReport)

    await h.service.onAgentStatus(
      statusEvent({ state: 'blocked', receivedAt: 70, terminalId: 'term-1' })
    )
    expect(h.pushed).toHaveLength(afterReport.length + 1)
    expect(h.pushed).toEqual(boardWrites(h.storage).map((_, index) => (h.pushed[0] ?? 0) + index))
    expect(h.pushed.at(-1)).toBe((await h.data()).revision)
  })
})

describe('a card that a command removes', () => {
  it('takes its description with it, also when its column is deleted', async () => {
    const h = createServiceHarness({ data: board() })
    await h.service.setDescription('card-notes', 'Notes', page(1))
    await h.service.setDescription('card-guide', 'Guide', page(1))
    await h.service.setDescription('card-login', 'Login', page(1))
    expect(h.storage.values.has('desc:card-notes')).toBe(true)

    await h.send({ type: 'card.delete', cardId: 'card-notes' })
    expect(h.storage.values.has('desc:card-notes')).toBe(false)
    await h.send({ type: 'column.delete', columnId: 'col-doing' })
    expect(h.storage.values.has('desc:card-guide')).toBe(false)
    expect(h.storage.values.has('desc:card-login')).toBe(true)
  })

  it('does not get its description back from a save that was already on its way', async () => {
    const h = createServiceHarness({ data: board() })
    await h.service.load()
    // Both reach the chain in this order: the delete, then the save right behind it.
    const [deleted, saved] = await Promise.all([
      h.service.command({ command: { type: 'card.delete', cardId: 'card-notes' } }),
      h.service.setDescription('card-notes', 'Late text', page(1))
    ])
    expect(deleted.ok).toBe(true)
    expect(saved).toEqual({ ok: false, error: 'Card not found.' })
    expect(h.storage.values.has('desc:card-notes')).toBe(false)
  })
})
