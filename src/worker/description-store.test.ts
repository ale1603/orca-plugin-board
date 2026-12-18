import { describe, expect, it } from 'vitest'
import { FakeStorage } from '../../test/fake-storage'
import { LIMITS } from '../shared/limits'
import { board, card } from '../shared/test-data'
import { DescriptionStore } from './description-store'

const open = (storage: FakeStorage, blocked?: string) =>
  new DescriptionStore(storage, () => blocked)

const stored = (storage: FakeStorage, cardId = 'card-notes') => storage.values.get(`desc:${cardId}`)

// Saves of one page: the same session, a count that grows.
const page = (seq: number, session = 'page-1') => ({ session, seq })

describe('get', () => {
  it('reads nothing as empty text', async () => {
    const storage = new FakeStorage().seed('board', board())
    expect(await open(storage).get('card-notes')).toEqual({ ok: true, text: '' })
  })

  // A card is on the board only once the board was written, so its store is never empty.
  it('does not take a store with no keys at all as one without the description', async () => {
    expect(await open(new FakeStorage()).get('card-notes')).toEqual({
      ok: false,
      error: 'Could not read the description. Try again.'
    })
  })

  it('reads what was written', async () => {
    const storage = new FakeStorage().seed('desc:card-notes', { text: 'Draft' })
    expect(await open(storage).get('card-notes')).toEqual({ ok: true, text: 'Draft' })
  })

  it.each([
    ['text', 'Draft'],
    ['a text that is not text', { text: 5 }],
    ['a text over the limit', { text: 'x'.repeat(LIMITS.description + 1) }]
  ])('refuses a stored value that is %s', async (_name, value) => {
    const storage = new FakeStorage().seed('desc:card-notes', value)
    expect(await open(storage).get('card-notes')).toEqual({
      ok: false,
      error: 'The saved description is damaged.'
    })
  })

  it('returns a readable error, with the reason apart, when the storage fails', async () => {
    const storage = new FakeStorage()
    storage.failReads()
    expect(await open(storage).get('card-notes')).toEqual({
      ok: false,
      error: 'Could not read the description. Try again.',
      detail: 'The storage rejected the call.'
    })
  })
})

describe('set', () => {
  it('stores the text under desc:<cardId>', async () => {
    const storage = new FakeStorage()
    expect(await open(storage).set('card-notes', 'First draft', page(1))).toEqual({
      ok: true,
      applied: true
    })
    expect(stored(storage)).toEqual({ text: 'First draft' })
  })

  it('ignores a save of a page that comes after a newer or equal one of the same page', async () => {
    const storage = new FakeStorage()
    const store = open(storage)
    await store.set('card-notes', 'Newer', page(5))
    const writes = storage.writes().length
    expect(await store.set('card-notes', 'Older', page(4))).toEqual({ ok: true, applied: false })
    expect(await store.set('card-notes', 'Same', page(5))).toEqual({ ok: true, applied: false })
    expect(stored(storage)).toEqual({ text: 'Newer' })
    expect(storage.writes()).toHaveLength(writes)
    expect(await store.set('card-notes', 'Next', page(6))).toEqual({ ok: true, applied: true })
  })

  it('never ignores the first save of a page that was just loaded, whatever an earlier page counted', async () => {
    const store = open(new FakeStorage())
    await store.set('card-notes', 'From the first page', page(40, 'page-1'))
    expect(await store.set('card-notes', 'From the second', page(1, 'page-2'))).toEqual({
      ok: true,
      applied: true
    })
    // The counts of the first page mean nothing now that the second one has saved...
    expect(await store.set('card-notes', 'Again, first', page(41, 'page-1'))).toEqual({
      ok: true,
      applied: true
    })
  })

  it('counts each card on its own', async () => {
    const store = open(new FakeStorage())
    await store.set('card-notes', 'One', page(9))
    expect(await store.set('card-login', 'Two', page(1))).toMatchObject({ applied: true })
  })

  it('keeps the newest text when two saves of one page overlap, in either order', async () => {
    for (const order of [
      [2, 1],
      [1, 2]
    ]) {
      const storage = new FakeStorage()
      const store = open(storage)
      await Promise.all(order.map((seq) => store.set('card-notes', `text ${seq}`, page(seq))))
      expect(stored(storage)).toEqual({ text: 'text 2' })
    }
  })

  it('lets text be cleared, and an older save cannot bring it back', async () => {
    const storage = new FakeStorage()
    const store = open(storage)
    await store.set('card-notes', 'Something', page(1))
    expect(await store.set('card-notes', '', page(2))).toEqual({ ok: true, applied: true })
    expect(await store.set('card-notes', 'Something', page(1))).toEqual({
      ok: true,
      applied: false
    })
    expect(stored(storage)).toEqual({ text: '' })
  })

  it('accepts text of exactly the limit and refuses one character more', async () => {
    const storage = new FakeStorage()
    const store = open(storage)
    expect(await store.set('card-notes', 'x'.repeat(LIMITS.description), page(1))).toMatchObject({
      ok: true
    })
    const result = await store.set('card-notes', 'x'.repeat(LIMITS.description + 1), page(2))
    expect(result).toEqual({
      ok: false,
      error: 'The description is too long (at most 20000 characters).'
    })
    expect(stored(storage)).toEqual({ text: 'x'.repeat(LIMITS.description) })
  })

  it.each([-1, 1.5, Number.NaN, Infinity])('refuses the save number %s', async (seq) => {
    const storage = new FakeStorage()
    expect(await open(storage).set('card-notes', 'Text', page(seq))).toMatchObject({ ok: false })
    expect(storage.calls).toEqual([])
  })

  it('keeps newlines and tabs, and refuses ESC, other controls and text-direction marks', async () => {
    const store = open(new FakeStorage())
    expect(await store.set('card-notes', 'one\n\ttwo', page(1))).toMatchObject({ ok: true })
    for (const bad of ['\u001b[31mred', 'a\u0000b', 'a\u202eb', 'a\u200fb', 'a\rb']) {
      expect(await store.set('card-notes', bad, page(2))).toMatchObject({
        ok: false,
        error: expect.stringContaining('control characters')
      })
    }
  })

  it('overwrites a damaged stored value', async () => {
    const storage = new FakeStorage().seed('desc:card-notes', { text: 5 })
    expect(await open(storage).set('card-notes', 'Fresh', page(1))).toEqual({
      ok: true,
      applied: true
    })
    expect(stored(storage)).toEqual({ text: 'Fresh' })
  })

  it('returns a readable error and keeps the old text when the write fails, and goes on after', async () => {
    const storage = new FakeStorage().seed('desc:card-notes', { text: 'Old' })
    const store = open(storage)
    storage.failNthWrite(1)
    expect(await store.set('card-notes', 'New', page(1))).toMatchObject({
      ok: false,
      error: 'Could not save the description. Try again.'
    })
    expect(stored(storage)).toEqual({ text: 'Old' })
    // A save that did not reach storage counts for nothing: the same save can be sent again.
    expect(await store.set('card-notes', 'New', page(1))).toEqual({ ok: true, applied: true })
  })
})

describe('card ids', () => {
  it.each(['', 'a:b', 'x'.repeat(65), 'a b', '../board'])(
    'refuses %j and touches nothing',
    async (id) => {
      const storage = new FakeStorage()
      const store = open(storage)
      expect(await store.get(id)).toMatchObject({ ok: false })
      expect(await store.set(id, 'Text', page(1))).toMatchObject({ ok: false })
      expect(await store.delete(id)).toMatchObject({ ok: false })
      expect(storage.calls).toEqual([])
    }
  )
})

describe('delete', () => {
  it('removes the description, and is fine when there is none', async () => {
    const storage = new FakeStorage().seed('desc:card-notes', { text: 'Gone soon' })
    const store = open(storage)
    expect(await store.delete('card-notes')).toEqual({ ok: true })
    expect(storage.values.has('desc:card-notes')).toBe(false)
    expect(await store.delete('card-notes')).toEqual({ ok: true })
  })

  it('forgets the saves of the card, so a new card with that id starts afresh', async () => {
    const store = open(new FakeStorage())
    await store.set('card-notes', 'One', page(9))
    await store.delete('card-notes')
    expect(await store.set('card-notes', 'Again', page(1))).toMatchObject({ applied: true })
  })

  it('returns a readable error when the storage fails', async () => {
    const storage = new FakeStorage().seed('desc:card-notes', { text: 'Stay' })
    storage.failNthWrite(1)
    expect(await open(storage).delete('card-notes')).toMatchObject({
      ok: false,
      error: 'Could not delete the description. Try again.'
    })
    expect(stored(storage)).toEqual({ text: 'Stay' })
  })
})

describe('when writes are not allowed', () => {
  it('refuses set, delete and prune without any storage write, and still reads', async () => {
    const storage = new FakeStorage().seed('desc:card-notes', { text: 'Keep' })
    const store = open(storage, 'Read-only.')
    expect(await store.set('card-notes', 'Change', page(2))).toEqual({
      ok: false,
      error: 'Read-only.'
    })
    expect(await store.delete('card-notes')).toEqual({ ok: false, error: 'Read-only.' })
    expect(await store.scan(board({ cards: [] }), true)).toEqual({ ok: false, error: 'Read-only.' })
    expect(storage.writes()).toEqual([])
    expect(await store.get('card-notes')).toMatchObject({ ok: true, text: 'Keep' })
  })
})

describe('scan', () => {
  const kept = [
    'board',
    'board.corrupt-5',
    'description',
    'descriptions:card-gone',
    'desc:card-notes',
    'desc:card-login'
  ]

  it('removes desc: keys of cards that are gone, and only those', async () => {
    const storage = new FakeStorage()
    for (const key of [...kept, 'desc:card-gone', 'desc:', 'desc:not valid:id']) {
      storage.seed(key, { text: 'x' })
    }
    const data = board({ cards: [card(), card({ id: 'card-login' })], runs: [] })
    expect(await open(storage).scan(data, true)).toEqual({ ok: true, removed: 3 })
    expect([...storage.values.keys()].toSorted()).toEqual(kept.toSorted())
  })

  it('leaves them in place, counted in the total, when asked not to remove', async () => {
    const storage = new FakeStorage().seed('desc:card-gone', { text: 'x' })
    expect(await open(storage).scan(board(), false)).toEqual({ ok: true, removed: 0 })
    expect(storage.values.has('desc:card-gone')).toBe(true)
  })

  it('removes nothing when every description has its card', async () => {
    const storage = new FakeStorage().seed('desc:card-notes', { text: 'x' })
    expect(await open(storage).scan(board(), true)).toEqual({ ok: true, removed: 0 })
    expect(storage.writes()).toEqual([])
  })

  it('stops at the first failure with a readable error', async () => {
    const storage = new FakeStorage().seed('desc:a', 1).seed('desc:b', 1)
    storage.failNthWrite(1)
    const result = await open(storage).scan(board(), true)
    expect(result).toMatchObject({
      ok: false,
      error: 'Could not delete an old description. Try again.'
    })
    expect(storage.writes()).toHaveLength(1)
  })

  it('returns a readable error when the keys cannot be listed', async () => {
    const storage = new FakeStorage()
    storage.failReads()
    expect(await open(storage).scan(board(), true)).toMatchObject({
      ok: false,
      error: expect.stringContaining('Could not list the saved keys')
    })
  })
})
