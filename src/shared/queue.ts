import { refuse, type Ctx } from './context'
import { LIMITS } from './limits'
import { t } from './i18n'
import { findCard, findColumn } from './lookup'
import { isInFlight, isOpen } from './run-state'
import type { BoardData, Run } from './types'

type RunParts = Pick<Run, 'cardId' | 'columnId' | 'ruleId' | 'moveSeq' | 'attempt'>

// Ids never contain ':', so the key reads back unambiguously.
export const launchKey = (run: Pick<Run, 'cardId' | 'moveSeq' | 'ruleId' | 'attempt'>): string =>
  `${run.cardId}:${run.moveSeq}:${run.ruleId}:${run.attempt}`

export const makeRun = (parts: RunParts, ctx: Ctx): Run => ({
  id: ctx.newId(),
  key: launchKey(parts),
  cardId: parts.cardId,
  columnId: parts.columnId,
  ruleId: parts.ruleId,
  attempt: parts.attempt,
  moveSeq: parts.moveSeq,
  state: 'queued',
  createdAt: ctx.now,
  updatedAt: ctx.now
})

// A queued run waits for its rule, so a rule that stays busy would let them pile up.
export function checkQueueRoom(data: BoardData, adding: number): void {
  const waiting = data.runs.filter((run) => run.state === 'queued').length
  if (adding > 0 && waiting + adding > LIMITS.queuedRuns) {
    refuse(t('refuse.queueFull'))
  }
}

// Reads the card's current column and moveSeq, so call it after the card has moved.
export function enqueueForMove(
  data: BoardData,
  cardId: string,
  columnId: string,
  ctx: Ctx
): { data: BoardData; queued: string[] } {
  const card = findCard(data, cardId)
  const column = findColumn(data, columnId)
  const runs = column.rules
    .filter((rule) => rule.enabled)
    .map((rule) =>
      makeRun(
        {
          cardId: card.id,
          columnId: column.id,
          ruleId: rule.id,
          moveSeq: card.moveSeq,
          attempt: 0
        },
        ctx
      )
    )
  checkQueueRoom(data, runs.length)
  return { data: { ...data, runs: [...data.runs, ...runs] }, queued: runs.map((run) => run.id) }
}

// The oldest queued run of each rule, unless that rule has a run in flight. `runs` is in
// enqueue order. A rule edited or disabled after a run was queued does not change the run: it
// keeps its rule id, and the launcher reads the rule as it is when the run starts.
export function nextToLaunch(data: BoardData): Run[] {
  const busy = new Set(data.runs.filter(isInFlight).map((run) => run.ruleId))
  const next: Run[] = []
  for (const run of data.runs) {
    if (run.state === 'queued' && !busy.has(run.ruleId)) {
      busy.add(run.ruleId)
      next.push(run)
    }
  }
  return next
}

// Whether no other run of the rule is in flight: a rule runs one at a time.
export const isRuleFree = (data: BoardData, ruleId: string, exceptRunId: string): boolean =>
  !data.runs.some((run) => run.id !== exceptRunId && run.ruleId === ruleId && isInFlight(run))

export const dropQueuedRuns = (data: BoardData, drop: (run: Run) => boolean): BoardData => ({
  ...data,
  runs: data.runs.filter((run) => run.state !== 'queued' || !drop(run))
})

// Keeps the latest `historyPerCard` finished runs of each card. Queued and in-flight runs are
// never pruned; finished runs of a card that no longer exists have nothing to be history of.
export function pruneRuns(data: BoardData): BoardData {
  const cardIds = new Set(data.cards.map((card) => card.id))
  const kept = new Map<string, number>()
  const runs = data.runs.toReversed().filter((run) => {
    if (isOpen(run)) {
      return true
    }
    const count = kept.get(run.cardId) ?? 0
    if (!cardIds.has(run.cardId) || count >= LIMITS.historyPerCard) {
      return false
    }
    kept.set(run.cardId, count + 1)
    return true
  })
  return runs.length === data.runs.length ? data : { ...data, runs: runs.toReversed() }
}
