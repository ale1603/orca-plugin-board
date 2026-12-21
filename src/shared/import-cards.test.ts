import { describe, expect, it } from 'vitest'
import { Refusal } from './context'
import { importCards, type CardToImport } from './import-cards'
import { LIMITS } from './limits'
import { board, card, deepFreeze, testContext } from './test-data'

const entry = (n: number): CardToImport => ({
  title: `Issue ${n}`,
  link: { url: `https://gitlab.example.com/team/tools/-/issues/${n}`, ref: `team/tools#${n}` }
})

describe('importing cards', () => {
  it('adds a card per entry at the foot of the column, with its link', () => {
    const data = deepFreeze(board())
    const result = importCards(data, 'col-doing', [entry(1), entry(2)], testContext())

    const added = result.data.cards.slice(-2)
    expect(added).toMatchObject([
      { title: 'Issue 1', columnId: 'col-doing', moveSeq: 1, link: entry(1).link },
      { title: 'Issue 2', columnId: 'col-doing', moveSeq: 1, link: entry(2).link }
    ])
    expect(result.added).toEqual([
      { cardId: added[0]?.id, url: entry(1).link.url },
      { cardId: added[1]?.id, url: entry(2).link.url }
    ])
    expect(result.skipped).toBe(0)
  })

  it('queues nothing, even in a column whose rules would start an agent for a new card', () => {
    const data = board()
    expect(data.columns.find((column) => column.id === 'col-review')?.rules.length).toBeGreaterThan(
      0
    )

    const result = importCards(data, 'col-review', [entry(1), entry(2)], testContext())

    expect(result.data.runs).toEqual(data.runs)
    expect(result.data.cards).toHaveLength(data.cards.length + 2)
  })

  it('skips an issue a card already links to, and one listed twice', () => {
    const data = board({
      cards: [
        card({ link: entry(1).link }),
        ...board().cards.filter((each) => each.id !== 'card-notes')
      ]
    })
    const result = importCards(data, 'col-todo', [entry(1), entry(2), entry(2)], testContext())

    expect(result.added.map((added) => added.url)).toEqual([entry(2).link.url])
    expect(result.skipped).toBe(2)
  })

  it('refuses an unknown column, and more cards than the board holds', () => {
    expect(() => importCards(board(), 'col-nope', [entry(1)], testContext())).toThrow(Refusal)
    const full = board({
      cards: Array.from({ length: LIMITS.cards - 1 }, (_, index) =>
        card({ id: `c${index}`, columnId: 'col-todo' })
      )
    })
    expect(() => importCards(full, 'col-todo', [entry(1), entry(2)], testContext())).toThrow(
      /room for 1 more cards/
    )
    expect(importCards(full, 'col-todo', [entry(1)], testContext()).added).toHaveLength(1)
  })
})
