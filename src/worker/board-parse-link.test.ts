import { describe, expect, it } from 'vitest'
import { board, card } from '../shared/test-data'
import { parseBoard } from './board-parse'

const roundTrip = (value: unknown): unknown => JSON.parse(JSON.stringify(value))
const link = { url: 'https://gitlab.example.com/team/tools/-/issues/1', ref: 'team/tools#1' }

describe('parseBoard and a card’s link', () => {
  it('accepts a card with a link, and one without', () => {
    const data = board({ cards: [card({ link }), card({ id: 'card-plain', title: 'Plain' })] })
    expect(parseBoard(roundTrip(data))).toEqual({ ok: true, data, droppedRuns: 0 })
  })

  it.each([
    [
      { url: 'javascript:1', ref: 'x#1' },
      'cards[0]: The card link must be an http or https address'
    ],
    [{ ...link, more: 1 }, 'cards[0]: The command has a field that is not allowed'],
    [{ url: link.url }, 'cards[0]: The card link name must be text'],
    ['https://a.example/x', 'cards[0]: The card link must be an object']
  ])('refuses the damaged link %j', (damaged, reason) => {
    const data = board({ cards: [card({ link })] })
    const stored = { ...data, cards: data.cards.map((entry) => ({ ...entry, link: damaged })) }
    expect(parseBoard(roundTrip(stored))).toEqual({
      ok: false,
      error: expect.stringContaining(reason)
    })
  })
})
