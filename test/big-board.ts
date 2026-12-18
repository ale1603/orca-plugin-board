import { LIMITS } from '../src/shared/limits'
import { board, card, rule, run, withRules } from '../src/shared/test-data'
import type { BoardData, Card, Run } from '../src/shared/types'
import { bytesOf } from '../src/worker/board-budget'

// A card title of the full length in a script that takes three bytes a character.
export const CJK_TITLE = '界'.repeat(LIMITS.title)

// A board with no runs and no cards whose revision is fixed, so saving it does not change its
// size by a digit.
export const emptyBoard = (): BoardData => {
  const data = board({ cards: [], runs: [], revision: 100 })
  return { ...data, columns: data.columns.map((column) => ({ ...column, rules: [] })) }
}

// `data` grown to exactly `target` bytes of compact JSON: cards with full-length CJK titles, and
// one rule in Todo whose prompt takes up the rest.
export function boardOfBytes(data: BoardData, target: number): BoardData {
  const withDial = (cards: Card[], chars: number): BoardData => ({
    ...withRules(data, 'col-todo', [
      rule({ id: 'rule-dial', name: 'Dial', prompt: 'x'.repeat(chars) })
    ]),
    cards
  })
  const cards = [...data.cards]
  // Counted card by card (its JSON and a comma), not by writing the whole board out each time:
  // that was quadratic, and slow enough to time out under a loaded machine.
  let size = bytesOf(withDial(cards, 1))
  for (let index = 1; ; index += 1) {
    const next = card({ id: `card-fill-${index}`, title: CJK_TITLE, columnId: 'col-todo' })
    const grown = size + bytesOf(next) + (cards.length > 0 ? 1 : 0)
    if (grown > target) {
      break
    }
    cards.push(next)
    size = grown
  }
  // The exact size, written out once.
  const chars = 1 + target - bytesOf(withDial(cards, 1))
  if (chars < 1 || chars > LIMITS.prompt) {
    throw new Error(`Cannot reach ${target} bytes: ${chars} characters left for the filler.`)
  }
  return withDial(cards, chars)
}

// Finished runs of the invented kind, oldest first, each with a message of `messageChars`.
export function finishedRuns(count: number, messageChars = 0, cardId = 'card-notes'): Run[] {
  return Array.from({ length: count }, (_, index) =>
    run({
      id: `old-${cardId}-${index}`,
      cardId,
      attempt: index,
      state: 'failed',
      ...(messageChars > 0 ? { message: '界'.repeat(messageChars) } : {})
    })
  )
}
