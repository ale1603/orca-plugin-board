import { describe, expect, it } from 'vitest'
import { board } from '../shared/test-data'
import { FakeStorage } from '../../test/fake-storage'
import { createServiceHarness } from '../../test/service-harness'
import { boardAppeared } from './board-store'

const addCard = { type: 'card.add', columnId: 'col-todo', title: 'Plan the demo' } as const

// A board with two descriptions, as the person left it.
function stored(): FakeStorage {
  return new FakeStorage()
    .seed('board', board())
    .seed('desc:card-notes', { text: 'Collect the merged changes.' })
    .seed('desc:card-login', { text: 'It fails one run in ten on the build machines.' })
}

// Orca answers a read of a file it cannot read for a moment as if the store were empty. Each call
// named here (`get:<key>` or `keys`) is answered so once; a name given twice, twice.
function blankOnce(storage: FakeStorage, ...calls: string[]): void {
  const left = [...calls]
  storage.blankWhen = ({ op, key }) => {
    const index = left.indexOf(key === undefined ? op : `${op}:${key}`)
    return index >= 0 && left.splice(index, 1).length > 0
  }
}

describe('a store Orca answers as empty for a moment at start', () => {
  it('with descriptions still listed: the board is not loaded, and a later load reads it', async () => {
    const storage = stored()
    const kept = new Map(storage.values)
    blankOnce(storage, 'get:board')
    const h = createServiceHarness({ storage })
    await expect(h.service.load()).rejects.toMatchObject({
      message: 'Could not read the saved board. Try again.'
    })
    expect(storage.writes()).toEqual([])

    // The next call reads it again.
    expect((await h.service.load()).data.cards).toHaveLength(3)
    expect(storage.values).toEqual(kept)
  })

  it('with the keys answered as none too: nothing is pruned, and the first change overwrites nothing', async () => {
    const storage = stored()
    const kept = new Map(storage.values)
    blankOnce(storage, 'get:board', 'keys')
    const h = createServiceHarness({ storage })
    // Both reads said the store is empty, so an empty board is shown.
    expect((await h.service.load()).data.cards).toEqual([])

    expect(await h.send(addCard)).toMatchObject({ ok: false, error: boardAppeared() })
    expect(await h.send(addCard)).toMatchObject({ ok: false, error: boardAppeared() })
    await h.service.idle()
    expect(storage.writes()).toEqual([])
    expect(storage.values).toEqual(kept)
    expect(h.pushed).toEqual([])
  })

  it('still locked at the first change: the refused write does not end the guard', async () => {
    const storage = stored()
    const kept = new Map(storage.values)
    // Empty at load and at the first save's look; Orca then refuses the write itself.
    blankOnce(storage, 'get:board', 'keys', 'get:board')
    storage.failNthWrite(1)
    const h = createServiceHarness({ storage })
    expect((await h.service.load()).data.cards).toEqual([])

    expect((await h.send(addCard)).ok).toBe(false)
    expect(await h.send(addCard)).toMatchObject({ ok: false, error: boardAppeared() })
    expect(storage.values).toEqual(kept)
  })

  it('a description the scan saw is not opened as empty when its read is answered as none', async () => {
    const storage = stored()
    const h = createServiceHarness({ storage })
    await h.service.load()
    blankOnce(storage, 'get:desc:card-notes')
    expect(await h.service.getDescription('card-notes')).toEqual({
      ok: false,
      error: 'Could not read the description. Try again.'
    })
    expect(await h.service.getDescription('card-notes')).toEqual({
      ok: true,
      text: 'Collect the merged changes.'
    })
    // A card that never had one opens empty as before.
    expect(await h.service.getDescription('card-guide')).toEqual({ ok: true, text: '' })
  })

  // The commonest store: a board and no descriptions. `keys()` still lists the board.
  it('with only the board listed: the board is not loaded, and a later load reads it', async () => {
    const storage = new FakeStorage().seed('board', board())
    blankOnce(storage, 'get:board')
    const h = createServiceHarness({ storage })
    await expect(h.service.load()).rejects.toMatchObject({
      message: 'Could not read the saved board. Try again.'
    })
    expect((await h.service.load()).data.cards).toHaveLength(3)
    expect(storage.writes()).toEqual([])
  })

  it('a description is not opened as empty when the scan listed nothing and its read is answered as none', async () => {
    const storage = stored()
    blankOnce(storage, 'keys')
    const h = createServiceHarness({ storage })
    await h.service.load()
    await h.service.idle()
    blankOnce(storage, 'get:desc:card-notes')
    expect(await h.service.getDescription('card-notes')).toEqual({
      ok: false,
      error: 'Could not read the description. Try again.'
    })
    // The same with the listing answered as none too: a store with cards is never empty.
    blankOnce(storage, 'get:desc:card-notes', 'keys')
    expect((await h.service.getDescription('card-notes')).ok).toBe(false)
    expect(await h.service.getDescription('card-notes')).toEqual({
      ok: true,
      text: 'Collect the merged changes.'
    })
    expect(storage.values.get('desc:card-notes')).toEqual({ text: 'Collect the merged changes.' })
  })
})
