import { describe, expect, it } from 'vitest'
import { board, card } from '../shared/test-data'
import { foldText, matchText, searchWords, shownColumns, titleMatches } from './search'

const titled = (...titles: string[]) =>
  board({
    cards: titles.map((title, n) => card({ id: `card-${n + 1}`, title, columnId: 'col-todo' }))
  })

describe('foldText', () => {
  it('ignores case and accents', () => {
    expect(foldText('Résumé ÉTÉ Ångström naïve')).toBe('resume ete angstrom naive')
  })

  it('unfolds compatibility forms', () => {
    expect(foldText('ＡＢＣ ﬁle')).toBe('abc file')
  })
})

describe('searchWords', () => {
  it('is empty for a blank search', () => {
    expect(searchWords('')).toEqual([])
    expect(searchWords('   \t ')).toEqual([])
  })

  it('splits on any whitespace and folds each word', () => {
    expect(searchWords('  Café   Login\tTEST ')).toEqual(['cafe', 'login', 'test'])
  })
})

describe('titleMatches', () => {
  it('needs every word, in any order, anywhere in the title', () => {
    const words = searchWords('test flaky')
    expect(titleMatches('Fix the flaky login test', words)).toBe(true)
    expect(titleMatches('Fix the login test', words)).toBe(false)
  })

  it('matches without regard to case or accents, both ways', () => {
    expect(titleMatches('Update the résumé template', searchWords('RESUME'))).toBe(true)
    expect(titleMatches('Update the resume template', searchWords('résumé'))).toBe(true)
  })

  it('matches everything when there are no words', () => {
    expect(titleMatches('Anything', [])).toBe(true)
  })
})

describe('shownColumns', () => {
  it('keeps every card, in order, without a search', () => {
    const data = titled('Write the notes', 'Fix the test')
    expect(shownColumns(data, '  ')[0]?.cardIds).toEqual(['card-1', 'card-2'])
  })

  it('keeps the matching cards of each column in their order, and every column', () => {
    const data = titled('Write the notes', 'Fix the test', 'Test the notes')
    const shown = shownColumns(data, 'notes')
    expect(shown.map((column) => column.id)).toEqual([
      'col-todo',
      'col-doing',
      'col-review',
      'col-done'
    ])
    expect(shown[0]?.cardIds).toEqual(['card-1', 'card-3'])
    expect(shown.slice(1).every((column) => column.cardIds.length === 0)).toBe(true)
  })

  it('shows no card when nothing matches', () => {
    const shown = shownColumns(titled('Write the notes'), 'zebra')
    expect(shown.flatMap((column) => column.cardIds)).toEqual([])
  })
})

describe('matchText', () => {
  it('counts the cards shown in every column', () => {
    const data = titled('Write the notes', 'Fix the test', 'Test the notes')
    expect(matchText(shownColumns(data, 'notes'))).toBe('2 cards match.')
    expect(matchText(shownColumns(data, 'fix'))).toBe('1 card matches.')
    expect(matchText(shownColumns(data, 'zebra'))).toBe('No cards match.')
  })
})
