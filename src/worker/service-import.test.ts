import { describe, expect, it } from 'vitest'
import type { GitlabItem } from '../shared/gitlab'
import { board } from '../shared/test-data'
import { FakeStorage } from '../../test/fake-storage'
import { createServiceHarness } from '../../test/service-harness'

const item = (n: number, overrides: Partial<GitlabItem> = {}): GitlabItem => ({
  url: `https://gitlab.example.com/team/tools/-/issues/${n}`,
  ref: `team/tools#${n}`,
  title: `Issue ${n}`,
  labels: [],
  description: `Text of ${n}`,
  ...overrides
})

describe('importing issues as cards', () => {
  it('adds the cards, stores their text, and tells the panel once', async () => {
    const h = createServiceHarness({ data: board() })
    const before = await h.data()

    const done = await h.service.importIssues('col-todo', [item(1), item(2)])

    expect(done).toEqual({ ok: true, added: 2, skipped: 0, notice: null })
    const data = await h.data()
    expect(data.cards.slice(-2)).toMatchObject([
      { title: 'Issue 1', columnId: 'col-todo', link: { ref: 'team/tools#1' } },
      { title: 'Issue 2', columnId: 'col-todo', link: { ref: 'team/tools#2' } }
    ])
    const [first, second] = data.cards.slice(-2)
    expect(await h.service.getDescription(first?.id ?? '')).toEqual({ ok: true, text: 'Text of 1' })
    expect(await h.service.getDescription(second?.id ?? '')).toEqual({
      ok: true,
      text: 'Text of 2'
    })
    expect(data.revision).toBe(before.revision + 1)
    expect(h.pushed.at(-1)).toBe(data.revision)
  })

  it('starts nothing, even into a column whose rules start an agent for a new card', async () => {
    const h = createServiceHarness({ data: board() })

    await h.service.importIssues('col-review', [item(1), item(2)])
    await h.service.idle()

    expect((await h.data()).runs).toEqual([])
    expect(h.host.calls.filter((call) => call.method === 'agentLaunch')).toEqual([])
  })

  it('skips an issue that is already a card, and a card without text gets no description', async () => {
    const h = createServiceHarness({ data: board() })
    await h.service.importIssues('col-todo', [item(1)])

    const again = await h.service.importIssues('col-doing', [item(1), item(2, { description: '' })])

    expect(again).toEqual({ ok: true, added: 1, skipped: 1, notice: null })
    const data = await h.data()
    expect(data.cards.filter((card) => card.link?.ref === 'team/tools#1')).toHaveLength(1)
    const added = data.cards.find((card) => card.link?.ref === 'team/tools#2')
    expect(await h.service.getDescription(added?.id ?? '')).toEqual({ ok: true, text: '' })
  })

  it('is refused, and the board stays as it was, for an unknown column', async () => {
    const h = createServiceHarness({ data: board() })
    const before = await h.data()

    expect(await h.service.importIssues('col-nope', [item(1)])).toEqual({
      ok: false,
      error: 'Column not found.'
    })
    expect(await h.data()).toEqual(before)
    expect(h.pushed).toEqual([])
  })

  it('says which cards could not keep their text, and keeps the cards', async () => {
    const h = createServiceHarness({ data: board() })
    await h.service.start()
    // The cards are saved; their descriptions are not.
    h.storage.failWhen = ({ op, key }) => op === 'set' && key?.startsWith('desc:') === true

    const done = await h.service.importIssues('col-todo', [item(1), item(2)])

    expect(done).toMatchObject({
      ok: true,
      added: 2,
      notice: expect.stringContaining('2 of the cards')
    })
    expect((await h.data()).cards.filter((card) => card.link)).toHaveLength(2)
  })

  it('is refused, and writes nothing, while the board is read-only', async () => {
    const storage = new FakeStorage().seed('board', { ...board(), version: 99 })
    const h = createServiceHarness({ storage })

    expect(await h.service.importIssues('col-todo', [item(1)])).toMatchObject({
      ok: false,
      error: expect.stringContaining('newer version')
    })
    expect(storage.writes()).toEqual([])
  })
})
