import { applyCommand } from '../shared/commands'
import { deriveCardState, isInFlight, latestRuns, type CardState } from '../shared/run-state'
import type { BoardData, Run, RunState } from '../shared/types'
import { isPreviewId } from './drop-target'

export const RUN_LABEL: Record<RunState, string> = {
  queued: 'Queued',
  launching: 'Launching',
  running: 'Running',
  'needs-you': 'Needs you',
  done: 'Done',
  failed: 'Failed',
  unknown: 'Unknown',
  dismissed: 'Dismissed'
}

// What a state means. A running run is followed only through what Orca reports for its terminal
// (or its new workspace), so the text promises no more than that.
export const RUN_HELP: Record<RunState, string> = {
  queued: 'Waiting for its turn: a rule runs one card at a time.',
  launching: 'Asking Orca to start the agent.',
  running:
    'The agent was started. This changes when Orca reports on it; if it stays after the agent is done, dismiss it.',
  'needs-you': 'The agent is blocked or waiting for you.',
  done: 'The agent finished and reported success.',
  failed: 'The run did not succeed.',
  unknown: 'The board cannot tell how this run ended.',
  dismissed: 'The board no longer follows this run.'
}

export const DISMISS_HELP: Record<'queued' | 'in-flight' | 'finished', string> = {
  queued: 'Takes it out of the queue.',
  'in-flight':
    "The board stops following it; the agent keeps going in Orca, and the rule's next queued card can start.",
  finished: 'Hides it from the card.'
}

export const ruleNameOf = (board: BoardData, ruleId: string): string =>
  board.columns.flatMap((column) => column.rules).find((rule) => rule.id === ruleId)?.name ??
  'A deleted rule'

// The worker's message (why it failed, or ended unknown) says more than the generic text.
const lineOf = (board: BoardData, run: Run): string =>
  `${ruleNameOf(board, run.ruleId)}: ${RUN_LABEL[run.state]}. ${run.message ?? RUN_HELP[run.state]}`

// A card's chip: the state that needs the most attention, explained rule by rule. `runs` may be
// any list holding the card's runs, in enqueue order.
export type RunChip = { state: CardState; text: string }

export function runChip(board: BoardData, runs: readonly Run[], cardId: string): RunChip {
  const latest = latestRuns(runs, cardId).filter((run) => run.state !== 'dismissed')
  return {
    state: deriveCardState(runs, cardId),
    text: latest.map((run) => lineOf(board, run)).join('\n')
  }
}

// Retry is offered on a failed or unknown run that is the latest of its move (the worker refuses
// the others); it is off, with the worker's own reason, when the worker would refuse it now.
export function retryOf(board: BoardData, run: Run): { off?: string } | undefined {
  const retried = board.runs.some(
    (entry) =>
      entry.cardId === run.cardId &&
      entry.ruleId === run.ruleId &&
      entry.moveSeq === run.moveSeq &&
      entry.attempt > run.attempt
  )
  if ((run.state !== 'failed' && run.state !== 'unknown') || retried || isPreviewId(run.id)) {
    return undefined
  }
  const result = applyCommand(
    board,
    { type: 'run.retry', runId: run.id },
    { now: 0, newId: () => 'check' }
  )
  return result.ok ? {} : { off: result.error }
}

export type HistoryRow = {
  run: Run
  rule: string
  column: string
  retry: { off?: string } | undefined
  // What dismissing it does, or undefined when it cannot be dismissed.
  dismiss: string | undefined
}

const dismissOf = (run: Run): string | undefined => {
  if (run.state === 'dismissed' || isPreviewId(run.id)) {
    return undefined
  }
  if (run.state === 'queued') {
    return DISMISS_HELP.queued
  }
  return isInFlight(run) ? DISMISS_HELP['in-flight'] : DISMISS_HELP.finished
}

// A card's runs, newest first.
export const historyOf = (board: BoardData, cardId: string): HistoryRow[] =>
  board.runs
    .filter((run) => run.cardId === cardId)
    .toReversed()
    .map((run) => ({
      run,
      rule: ruleNameOf(board, run.ruleId),
      column:
        board.columns.find((column) => column.id === run.columnId)?.name ?? 'A deleted column',
      retry: retryOf(board, run),
      dismiss: dismissOf(run)
    }))

// Run changes worth saying out loud between two boards: runs that started, need the person or
// ended. Queued and launching are steps on the way; dismissing is the person's own doing.
const NEWS: readonly RunState[] = ['running', 'needs-you', 'done', 'failed', 'unknown']

export function runNews(before: BoardData, after: BoardData): string {
  const was = new Map(before.runs.map((run) => [run.id, run.state]))
  return after.runs
    .filter((run) => {
      const state = was.get(run.id)
      return state !== undefined && state !== run.state && NEWS.includes(run.state)
    })
    .map((run) => {
      const title = after.cards.find((card) => card.id === run.cardId)?.title ?? 'A deleted card'
      return `${title}: ${ruleNameOf(after, run.ruleId)}, ${RUN_LABEL[run.state]}.`
    })
    .join(' ')
}
