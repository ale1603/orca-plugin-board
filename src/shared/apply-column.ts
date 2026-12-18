import type { Cmd } from './command-types'
import { refuse, type Applied, type Ctx } from './context'
import { LIMITS } from './limits'
import { cardsIn, findColumn, hasRunInFlight } from './lookup'
import { dropQueuedRuns, enqueueForMove } from './queue'
import type { BoardData } from './types'

function checkNameFree(data: BoardData, name: string, exceptId?: string): void {
  const taken = data.columns.some(
    (column) => column.id !== exceptId && column.name.toLowerCase() === name.toLowerCase()
  )
  if (taken) {
    refuse('A column with that name already exists.')
  }
}

export function addColumn(data: BoardData, command: Cmd<'column.add'>, ctx: Ctx): Applied {
  if (data.columns.length >= LIMITS.columns) {
    refuse(`The board is full (at most ${LIMITS.columns} columns).`)
  }
  checkNameFree(data, command.name)
  const column = { id: ctx.newId(), name: command.name, rules: [] }
  return { data: { ...data, columns: [...data.columns, column] }, queued: [] }
}

export function renameColumn(data: BoardData, command: Cmd<'column.rename'>): Applied {
  findColumn(data, command.columnId)
  checkNameFree(data, command.name, command.columnId)
  const columns = data.columns.map((column) =>
    column.id === command.columnId ? { ...column, name: command.name } : column
  )
  return { data: { ...data, columns }, queued: [] }
}

export function moveColumn(data: BoardData, command: Cmd<'column.move'>): Applied {
  const column = findColumn(data, command.columnId)
  if (command.toIndex >= data.columns.length) {
    refuse('That position does not exist on the board.')
  }
  if (command.toIndex === data.columns.indexOf(column)) {
    refuse('The column is already there.')
  }
  const rest = data.columns.filter((entry) => entry.id !== column.id)
  return { data: { ...data, columns: rest.toSpliced(command.toIndex, 0, column) }, queued: [] }
}

function withoutColumn(data: BoardData, columnId: string): BoardData {
  return {
    ...data,
    columns: data.columns.filter((column) => column.id !== columnId),
    cards: data.cards.filter((card) => card.columnId !== columnId)
  }
}

// With `moveCardsTo` the cards count as moved into that column: their moveSeq goes up and its
// rules queue runs for them. Without it they are deleted with their queued runs, unless one has a
// run in progress (see hasRunInFlight). The deleted column's rules go with it, and so do the runs
// still waiting on them; runs already in flight are left to finish.
export function deleteColumn(data: BoardData, command: Cmd<'column.delete'>, ctx: Ctx): Applied {
  const column = findColumn(data, command.columnId)
  if (data.columns.length === 1) {
    refuse('The last column cannot be deleted.')
  }
  const target =
    command.moveCardsTo === undefined ? undefined : findColumn(data, command.moveCardsTo)
  if (target?.id === column.id) {
    refuse('The cards cannot be moved into the column being deleted.')
  }
  const ruleIds = new Set(column.rules.map((rule) => rule.id))
  const leaving = cardsIn(data.cards, column.id)
  const stripped = withoutColumn(data, column.id)
  if (!target) {
    const busy = leaving.find((card) => hasRunInFlight(data, card.id))
    if (busy) {
      refuse(
        `“${busy.title}” has a run in progress. Dismiss it under Runs in that card first, or move the cards to another column.`
      )
    }
    const gone = new Set(leaving.map((card) => card.id))
    const next = dropQueuedRuns(stripped, (run) => ruleIds.has(run.ruleId) || gone.has(run.cardId))
    return { data: next, queued: [] }
  }
  const moved = leaving.map((card) => ({
    ...card,
    columnId: target.id,
    moveSeq: card.moveSeq + 1,
    updatedAt: ctx.now
  }))
  let next = dropQueuedRuns({ ...stripped, cards: [...stripped.cards, ...moved] }, (run) =>
    ruleIds.has(run.ruleId)
  )
  const queued: string[] = []
  for (const card of moved) {
    const result = enqueueForMove(next, card.id, target.id, ctx)
    next = result.data
    queued.push(...result.queued)
  }
  return { data: next, queued }
}
