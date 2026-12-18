import type { Run, RunState } from '../shared/types'

// The run in another state, with the message that explains it (none keeps no old message).
export function withState(run: Run, state: RunState, now: number, message?: string): Run {
  const next: Run = { ...run, state, updatedAt: now }
  if (message === undefined) {
    delete next.message
  } else {
    next.message = message
  }
  return next
}

export const isLive = (run: Pick<Run, 'state'>): boolean =>
  run.state === 'running' || run.state === 'needs-you'
