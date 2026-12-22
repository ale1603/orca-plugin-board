import { t, tn } from '../shared/i18n'
import type { BoardData } from '../shared/types'
import { columnsOf, type DropColumn } from './drag-slots'

// Lower case, without accents and with compatibility forms unfolded, so "resume" finds "Résumé"
// and a full-width "Ａ" finds "a".
export const foldText = (text: string): string =>
  text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()

// The folded words of a search; none when there is nothing to filter by.
export const searchWords = (query: string): string[] => foldText(query).split(/\s+/).filter(Boolean)

// A title matches when it holds every word of the search, in any order.
export function titleMatches(title: string, words: readonly string[]): boolean {
  const folded = foldText(title)
  return words.every((word) => folded.includes(word))
}

// Each column's cards as shown: those whose title matches the search, or all of them without one.
export function shownColumns(board: BoardData, query: string): DropColumn[] {
  const words = searchWords(query)
  const columns = columnsOf(board)
  if (words.length === 0) {
    return columns
  }
  const shown = new Set(
    board.cards.filter((card) => titleMatches(card.title, words)).map((card) => card.id)
  )
  return columns.map((column) => ({
    ...column,
    cardIds: column.cardIds.filter((id) => shown.has(id))
  }))
}

// "3 cards match", for the live region beside the search field.
export function matchText(shown: readonly DropColumn[]): string {
  const count = shown.reduce((sum, column) => sum + column.cardIds.length, 0)
  if (count === 0) {
    return t('search.matchNone')
  }
  return tn(count, 'search.matchOne', 'search.matchMany')
}
