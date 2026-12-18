import type { BoardCommand } from '../shared/commands'
import type { BoardData, Column } from '../shared/types'

// What deleting a column offers and what each choice does, for the dialog that asks.

export type DeleteColumnPlan = {
  column: Column
  cards: number
  // The columns the cards can move to, in board order.
  targets: Column[]
  // The one offered first: the column before, else the one after.
  defaultTarget: string | undefined
}

// Undefined when the column is gone. The only column has no targets: the worker refuses to delete
// it, so the menu does not offer it.
export function deleteColumnPlan(board: BoardData, columnId: string): DeleteColumnPlan | undefined {
  const at = board.columns.findIndex((column) => column.id === columnId)
  const column = board.columns[at]
  if (!column) {
    return undefined
  }
  return {
    column,
    cards: board.cards.filter((card) => card.columnId === columnId).length,
    targets: board.columns.filter((entry) => entry.id !== columnId),
    defaultTarget: (board.columns[at - 1] ?? board.columns[at + 1])?.id
  }
}

export type CardsChoice = { cards: 'move'; to: string } | { cards: 'delete' }

export const deleteColumnCommand = (columnId: string, choice: CardsChoice): BoardCommand =>
  choice.cards === 'move'
    ? { type: 'column.delete', columnId, moveCardsTo: choice.to }
    : { type: 'column.delete', columnId }

// The queued runs the delete drops: those of the column's rules and, when its cards go too, the
// cards' own.
export function droppedRuns(board: BoardData, columnId: string, choice: CardsChoice): number {
  const rules = new Set(
    board.columns.find((column) => column.id === columnId)?.rules.map((r) => r.id)
  )
  const cards = new Set(
    board.cards.filter((card) => card.columnId === columnId).map((card) => card.id)
  )
  return board.runs.filter(
    (run) =>
      run.state === 'queued' &&
      (rules.has(run.ruleId) || (choice.cards === 'delete' && cards.has(run.cardId)))
  ).length
}

// Moved cards count as moved into the target, so each one queues a run of each of its rules that
// is on.
export function runsQueuedByMove(board: BoardData, columnId: string, to: string): number {
  const rules = board.columns.find((column) => column.id === to)?.rules ?? []
  const cards = board.cards.filter((card) => card.columnId === columnId).length
  return cards * rules.filter((rule) => rule.enabled).length
}
