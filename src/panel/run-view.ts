import { applyCommand } from '../shared/commands'
import { t } from '../shared/i18n'
import { deriveCardState, isInFlight, latestRuns, type CardState } from '../shared/run-state'
import type { BoardData, Run, RunState } from '../shared/types'
import { isPreviewId } from './drop-target'

export const runLabel = (state: RunState): string => t(`run.label.${state}`)

// What a state means. A running run is followed only through what Orca reports for its terminal
// (or its new workspace), so the text promises no more than that.
export const runHelp = (state: RunState): string => t(`run.help.${state}`)

export const dismissHelp = (kind: 'queued' | 'in-flight' | 'finished'): string =>
  t(`run.dismiss.${kind}`)

export const ruleNameOf = (board: BoardData, ruleId: string): string =>
  board.columns.flatMap((column) => column.rules).find((rule) => rule.id === ruleId)?.name ??
  t('run.deletedRule')

// The worker's message (why it failed, or ended unknown) says more than the generic text.
const lineOf = (board: BoardData, run: Run): string =>
  `${ruleNameOf(board, run.ruleId)}: ${runLabel(run.state)}. ${run.message ?? runHelp(run.state)}`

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
    return dismissHelp('queued')
  }
  return dismissHelp(isInFlight(run) ? 'in-flight' : 'finished')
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
        board.columns.find((column) => column.id === run.columnId)?.name ?? t('run.deletedColumn'),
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
      const title =
        after.cards.find((card) => card.id === run.cardId)?.title ?? t('run.deletedCard')
      return `${title}: ${ruleNameOf(after, run.ruleId)}, ${runLabel(run.state)}.`
    })
    .join(' ')
}
