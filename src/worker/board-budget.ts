import { BUDGETS, LIMITS, ORCA_STORAGE } from '../shared/limits'
import { cut } from '../shared/launch-text'
import { isOpen } from '../shared/run-state'
import type { BoardData } from '../shared/types'
import { failure, type Failure } from './storage-port'

// What a save is for decides how much room it may use. An `add` (a card, a column, a rule, a run
// queued by a move or a retry) must fit the soft budget; an `edit` (a rename, a move, a delete,
// a dismiss) may use up to the hard one; a `run` (a run changing state, which cannot be
// refused: the agent has started) may use everything Orca allows for one value.
export type SaveKind = 'add' | 'edit' | 'run'

const ROOM: Record<SaveKind, number> = {
  add: BUDGETS.boardSoft,
  edit: BUDGETS.boardHard,
  run: ORCA_STORAGE.valueBytes
}

const FULL_ADD = 'The board is full. Delete cards or rules you no longer need, then try again.'
const FULL_EDIT =
  'The board is too large to save this change. Delete cards you no longer need, then try again.'

export const bytesOf = (value: unknown): number => Buffer.byteLength(JSON.stringify(value))

const clipMessages = (data: BoardData): BoardData => {
  const long = (message: string | undefined) => (message?.length ?? 0) > LIMITS.runMessage
  return data.runs.some((run) => long(run.message))
    ? {
        ...data,
        runs: data.runs.map((run) =>
          run.message !== undefined && long(run.message)
            ? { ...run, message: cut(run.message, LIMITS.runMessage) }
            : run
        )
      }
    : data
}

// Drops finished runs, oldest first, until the board fits `limit`; runs that are queued or in
// flight are never dropped. The sizes are estimates until the final check, which is exact.
function trimRuns(data: BoardData, limit: number): BoardData {
  let size = bytesOf(data)
  if (size <= limit) {
    return data
  }
  const finished = data.runs.filter((run) => !isOpen(run))
  let dropped = 0
  while (size > limit && dropped < finished.length) {
    size -= bytesOf(finished[dropped]) + 1
    dropped += 1
  }
  const without = (count: number): BoardData => {
    const gone = new Set(finished.slice(0, count).map((run) => run.id))
    return { ...data, runs: data.runs.filter((run) => !gone.has(run.id)) }
  }
  let next = without(dropped)
  while (dropped < finished.length && bytesOf(next) > limit) {
    dropped += 1
    next = without(dropped)
  }
  return next
}

// The board as it will be stored: messages clipped, finished runs dropped past the soft budget,
// and a refusal when what is left does not fit the room this kind of save may use.
export function fitBoard(data: BoardData, kind: SaveKind): { ok: true; data: BoardData } | Failure {
  const fitted = trimRuns(clipMessages(data), BUDGETS.boardSoft)
  if (bytesOf(fitted) > ROOM[kind]) {
    return failure(kind === 'add' ? FULL_ADD : FULL_EDIT)
  }
  return { ok: true, data: fitted }
}
