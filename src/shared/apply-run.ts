import type { Cmd } from './command-types'
import { refuse, required, type Applied, type Ctx } from './context'
import { findCard, findRule } from './lookup'
import { checkQueueRoom, makeRun } from './queue'
import type { BoardData, Run } from './types'

const findRun = (data: BoardData, runId: string): Run =>
  required(
    data.runs.find((run) => run.id === runId),
    'Run not found.'
  )

// A retry is a new run of the same card, rule and move, with an attempt past every earlier one of
// that card and rule so no two runs share a key. The failed run stays as history. Only the
// latest run of a move can be retried, which also stops a double click from queueing two.
export function retryRun(data: BoardData, command: Cmd<'run.retry'>, ctx: Ctx): Applied {
  const run = findRun(data, command.runId)
  if (run.state !== 'failed' && run.state !== 'unknown') {
    refuse('Only failed or unknown runs can be retried.')
  }
  findCard(data, run.cardId)
  if (!findRule(data, run.ruleId).rule.enabled) {
    refuse('The rule is off; turn it on to retry.')
  }
  const ofRule = data.runs.filter(
    (entry) => entry.cardId === run.cardId && entry.ruleId === run.ruleId
  )
  if (ofRule.some((entry) => entry.moveSeq === run.moveSeq && entry.attempt > run.attempt)) {
    refuse('This run was already retried.')
  }
  const attempt = 1 + Math.max(...ofRule.map((entry) => entry.attempt))
  checkQueueRoom(data, 1)
  const retried = makeRun({ ...run, attempt }, ctx)
  return { data: { ...data, runs: [...data.runs, retried] }, queued: [retried.id] }
}

export function dismissRun(data: BoardData, command: Cmd<'run.dismiss'>, ctx: Ctx): Applied {
  const run = findRun(data, command.runId)
  if (run.state === 'dismissed') {
    refuse('This run is already dismissed.')
  }
  const runs = data.runs.map((entry) =>
    entry.id === run.id ? { ...entry, state: 'dismissed' as const, updatedAt: ctx.now } : entry
  )
  return { data: { ...data, runs }, queued: [] }
}
