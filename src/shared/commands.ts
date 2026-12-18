import { addCard, deleteCard, moveCard, renameCard } from './apply-card'
import { addColumn, deleteColumn, moveColumn, renameColumn } from './apply-column'
import { addRule, deleteRule, updateRule } from './apply-rule'
import { dismissRun, retryRun } from './apply-run'
import type { BoardCommand } from './command-types'
import { Refusal, type Applied, type Ctx } from './context'
import { parseCommand } from './parse-command'
import { pruneRuns } from './queue'
import type { BoardData } from './types'

export type { BoardCommand } from './command-types'
export type { Ctx } from './context'

export type ApplyResult =
  | { ok: true; data: BoardData; queued: string[] }
  | { ok: false; error: string }

function dispatch(data: BoardData, command: BoardCommand, ctx: Ctx): Applied {
  switch (command.type) {
    case 'card.add':
      return addCard(data, command, ctx)
    case 'card.rename':
      return renameCard(data, command, ctx)
    case 'card.move':
      return moveCard(data, command, ctx)
    case 'card.delete':
      return deleteCard(data, command)
    case 'column.add':
      return addColumn(data, command, ctx)
    case 'column.rename':
      return renameColumn(data, command)
    case 'column.move':
      return moveColumn(data, command)
    case 'column.delete':
      return deleteColumn(data, command, ctx)
    case 'rule.add':
      return addRule(data, command, ctx)
    case 'rule.update':
      return updateRule(data, command)
    case 'rule.delete':
      return deleteRule(data, command)
    case 'run.retry':
      return retryRun(data, command, ctx)
    case 'run.dismiss':
      return dismissRun(data, command, ctx)
  }
}

// Pure: `data` is never changed and the same input gives the same output. `command` is untrusted
// (it comes from the panel), so it is parsed first. `revision` is the store's to bump; `queued`
// lists the ids of the runs this command queued.
export function applyCommand(data: BoardData, command: unknown, ctx: Ctx): ApplyResult {
  try {
    const applied = dispatch(data, parseCommand(command), ctx)
    return { ok: true, data: pruneRuns(applied.data), queued: applied.queued }
  } catch (error) {
    if (error instanceof Refusal) {
      return { ok: false, error: error.message }
    }
    throw error
  }
}
