import { describe, expect, it } from 'vitest'
import { board, rule } from '../shared/test-data'
import { parseBoard } from './board-parse'

// A stored board whose Review column holds one rule with this target.
const storedWith = (target: object): unknown =>
  JSON.parse(
    JSON.stringify({
      ...board(),
      columns: board().columns.map((column) =>
        column.id === 'col-review'
          ? { ...column, rules: [{ ...rule({ id: 'rule-new' }), target }] }
          : column
      )
    })
  )

const targetOf = (stored: unknown) => {
  const parsed = parseBoard(stored)
  return parsed.ok ? parsed.data.columns[2]?.rules[0]?.target : parsed.error
}

describe('a new-workspace target in a stored board', () => {
  it.each([
    ['with a host', { mode: 'new', projectId: 'proj-app', hostId: 'local' }],
    ['without one, as saved before hosts existed', { mode: 'new', projectId: 'proj-app' }]
  ])('loads unchanged %s', (_label, target) => {
    expect(targetOf(storedWith(target))).toEqual(target)
  })

  it('is damage when the host is not text', () => {
    const stored = storedWith({ mode: 'new', projectId: 'proj-app', hostId: 7 })
    expect(parseBoard(stored).ok).toBe(false)
  })
})
