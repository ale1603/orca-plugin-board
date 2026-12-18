import { describe, expect, it } from 'vitest'
import { FakeStorage } from '../../test/fake-storage'
import { BUDGETS, LIMITS } from '../shared/limits'
import { board, card } from '../shared/test-data'
import { DescriptionStore } from './description-store'

// Room for five full descriptions: the rules are the same at any size, and filling the real 4 MiB
// costs about a hundred megabytes of JSON per run.
const BUDGET = 5 * LIMITS.description + 1_000

const open = (storage: FakeStorage) => new DescriptionStore(storage, () => undefined, BUDGET)

// Saves of one page: the same session, a count that grows.
const page = (seq: number, session = 'page-1') => ({ session, seq })

describe('the total of all descriptions', () => {
  // One description at the per-card limit is about 20 KB of JSON.
  const full = 'x'.repeat(LIMITS.description)

  it('is BUDGETS.descriptions unless told otherwise', async () => {
    const storage = new FakeStorage()
    // One value that leaves exactly 12 bytes: `{"text":"a"}` fits, one character more does not.
    storage.seed('desc:card-big', { text: 'x'.repeat(BUDGETS.descriptions - 12 - 11) })
    const store = new DescriptionStore(storage, () => undefined)
    await store.scan(board({ cards: [card({ id: 'card-big' })] }), true)
    expect(await store.set('card-a', 'ab', page(1))).toMatchObject({ ok: false })
    expect(await store.set('card-a', 'a', page(2))).toEqual({ ok: true, applied: true })
  })

  async function fillUp(store: DescriptionStore): Promise<number> {
    let count = 0
    for (;;) {
      const saved = await store.set(`card-${count}`, full, page(1))
      if (!saved.ok) {
        return count
      }
      count += 1
    }
  }

  it('is refused one description past the budget, with a message, and nothing is written for it', async () => {
    const storage = new FakeStorage()
    const store = open(storage)
    const count = await fillUp(store)
    expect(count).toBe(5)
    const sizes = [...storage.values.keys()].map((key) => storage.valueBytes(key))
    const total = sizes.reduce((sum, size) => sum + size, 0)
    expect(total).toBeLessThanOrEqual(BUDGET)
    expect(total + (sizes.at(0) ?? 0)).toBeGreaterThan(BUDGET)

    const refused = await store.set('card-more', full, page(1))
    expect(refused).toEqual({
      ok: false,
      error: 'There is no room left for descriptions. Shorten or delete some, then try again.'
    })
    expect(storage.values.has('desc:card-more')).toBe(false)
  })

  it('lets a description shrink, and a delete free room, when it is full', async () => {
    const storage = new FakeStorage()
    const store = open(storage)
    const count = await fillUp(store)
    // The same size again is not growth; a shorter text gives its room back.
    expect(await store.set('card-1', full, page(2))).toEqual({ ok: true, applied: true })
    expect(await store.set('card-more', full, page(1))).toMatchObject({ ok: false })
    expect(await store.set('card-0', 'short', page(2))).toEqual({ ok: true, applied: true })
    expect(await store.set('card-0', 'short', page(3))).toEqual({ ok: true, applied: true })
    expect(await store.set('card-more', full, page(1))).toMatchObject({ ok: true })
    expect(await store.set('card-other', full, page(1))).toMatchObject({ ok: false })
    expect(await store.delete('card-2')).toEqual({ ok: true })
    expect(await store.set('card-other', full, page(1))).toMatchObject({ ok: true })
    expect(storage.values.size).toBe(count + 1)
  })

  it('may shrink a description even when the store is over the budget, and only shrink', async () => {
    const storage = new FakeStorage()
    const count = Math.ceil(BUDGET / LIMITS.description) + 5
    for (let index = 0; index < count; index += 1) {
      storage.seed(`desc:card-${index}`, { text: full })
    }
    const cards = Array.from({ length: count }, (_, index) => card({ id: `card-${index}` }))
    const store = open(storage)
    await store.scan(board({ cards }), true)
    expect(await store.set('card-0', `${full}y`.slice(1), page(1))).toMatchObject({ applied: true })
    expect(await store.set('card-1', 'short', page(1))).toMatchObject({ applied: true })
    expect(await store.set('card-1', 'a bit longer', page(2))).toMatchObject({ ok: false })
  })

  it('counts a description that grows by what it adds, not by its whole new size', async () => {
    const storage = new FakeStorage()
    const store = open(storage)
    await fillUp(store)
    // Fill what is left to the last byte: `{"text":""}` is 11 bytes before the text.
    const used = [...storage.values.keys()].reduce((sum, key) => sum + storage.valueBytes(key), 0)
    const padding = BUDGET - used - 12
    await store.set('card-pad', 'p'.repeat(padding), page(1))

    const half = 'x'.repeat(LIMITS.description / 2)
    expect(await store.set('card-1', half, page(2))).toMatchObject({ applied: true })
    // It takes back the room it gave up, and not a byte more.
    expect(await store.set('card-1', full, page(3))).toMatchObject({ applied: true })
    expect(
      await store.set('card-1', `${full}y`.slice(0, LIMITS.description), page(4))
    ).toMatchObject({
      applied: true
    })
    expect(await store.set('card-pad', 'p'.repeat(padding + 2), page(2))).toMatchObject({
      ok: false
    })
    expect(await store.set('card-pad', 'p'.repeat(padding), page(3))).toMatchObject({
      applied: true
    })
  })

  it('is tallied from storage at the scan, so a restart over a full store is as strict', async () => {
    const storage = new FakeStorage()
    const count = await fillUp(open(storage))
    const cards = Array.from({ length: count }, (_, index) => card({ id: `card-${index}` }))
    const restarted = open(storage)
    await restarted.scan(board({ cards }), true)
    expect(await restarted.set('card-0', `${full}y`.slice(1), page(1))).toMatchObject({ ok: true })
    expect(await restarted.set('card-new', full, page(1))).toMatchObject({ ok: false })
  })
})
