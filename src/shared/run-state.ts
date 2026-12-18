import type { Run, RunState } from './types'

const IN_FLIGHT: readonly RunState[] = ['launching', 'running', 'needs-you']

// A run that holds its rule: nothing else of that rule starts until it ends.
export const isInFlight = (run: Pick<Run, 'state'>): boolean => IN_FLIGHT.includes(run.state)

// Queued or in flight: work the board still owes, never pruned.
export const isOpen = (run: Pick<Run, 'state'>): boolean =>
  run.state === 'queued' || isInFlight(run)

export type AgentStatus = { state: string; outcome?: string | null }

// `agent.status.changed` carries a state and, once done, an outcome. Only `success` is a success:
// any other outcome, or none, is a failure here; the run tracker then makes a missing outcome
// `unknown`, since Orca did not say. A state this version does not know keeps the run going.
export function mapAgentStatus({ state, outcome }: AgentStatus): RunState {
  switch (state) {
    case 'blocked':
    case 'waiting':
      return 'needs-you'
    case 'done':
      return outcome === 'success' ? 'done' : 'failed'
    default:
      return 'running'
  }
}

export type CardState =
  | 'none'
  | 'needs-you'
  | 'running'
  | 'launching'
  | 'queued'
  | 'failed'
  | 'unknown'
  | 'done'

const CHIP_ORDER: readonly CardState[] = [
  'needs-you',
  'running',
  'launching',
  'queued',
  'failed',
  'unknown',
  'done'
]

// The latest run of each rule on the card (`runs` is in enqueue order), a dismissed one included.
export function latestRuns(runs: readonly Run[], cardId: string): Run[] {
  const latest = new Map<string, Run>()
  for (const run of runs) {
    if (run.cardId === cardId) {
      latest.set(run.ruleId, run)
    }
  }
  return [...latest.values()]
}

// The chip of a card: the latest run of each rule decides, and a dismissed one hides its rule.
export function deriveCardState(runs: readonly Run[], cardId: string): CardState {
  const states = new Set<string>(latestRuns(runs, cardId).map((run) => run.state))
  return CHIP_ORDER.find((state) => states.has(state)) ?? 'none'
}
