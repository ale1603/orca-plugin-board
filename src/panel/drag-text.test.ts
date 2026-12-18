import { describe, expect, it } from 'vitest'
import type { BoardData } from '../shared/types'
import { placeAt } from './drag-slots'
import { positionText, titleOf } from './drag-text'

const BOARD: BoardData = {
  version: 1,
  revision: 1,
  columns: [
    { id: 'todo', name: 'Todo', rules: [] },
    { id: 'review', name: 'Review', rules: [] }
  ],
  cards: [
    {
      id: 'a',
      title: 'Write the release notes',
      columnId: 'todo',
      moveSeq: 1,
      createdAt: 0,
      updatedAt: 0
    },
    {
      id: 'b',
      title: 'Fix flaky login test',
      columnId: 'todo',
      moveSeq: 1,
      createdAt: 0,
      updatedAt: 0
    }
  ],
  runs: []
}
const COLUMNS = [
  { id: 'todo', cardIds: ['a', 'b'] },
  { id: 'review', cardIds: [] }
]

describe('positionText', () => {
  it('names the column and counts from one, with the carried card in the count', () => {
    expect(positionText(BOARD, COLUMNS, 'b')).toBe('Column Todo, position 2 of 2.')
    const moved = placeAt(COLUMNS, 'b', { columnId: 'review', index: 0 })
    expect(positionText(BOARD, moved, 'b')).toBe('Column Review, position 1 of 1.')
  })

  it('says "shown" while a search hides some of the column’s cards', () => {
    const filtered = [
      { id: 'todo', cardIds: ['b'] },
      { id: 'review', cardIds: [] }
    ]
    expect(positionText(BOARD, filtered, 'b')).toBe('Column Todo, position 1 of 1 shown.')
    const moved = placeAt(filtered, 'b', { columnId: 'review', index: 0 })
    expect(positionText(BOARD, moved, 'b')).toBe('Column Review, position 1 of 1.')
  })

  it('says nothing for a card or column it does not know', () => {
    expect(positionText(BOARD, COLUMNS, 'gone')).toBe('')
    expect(positionText(BOARD, [{ id: 'other', cardIds: ['a'] }], 'a')).toBe('')
  })
})

describe('titleOf', () => {
  it('is the card title, or a neutral name once the card is gone', () => {
    expect(titleOf(BOARD, 'a')).toBe('Write the release notes')
    expect(titleOf(BOARD, 'gone')).toBe('The card')
  })
})
