import { t } from '../shared/i18n'
import { mapAgentStatus } from '../shared/run-state'
import type { Run, RunState } from '../shared/types'
import type { AgentStatusEvent, WorkspaceRemovedEvent } from './orca-worker'
import { isLive, withState } from './run-update'

// Events that arrive while a launch is still in flight are kept this long, at most this many.
const BUFFER_MAX = 50
const BUFFER_TTL_MS = 60_000

// No outcome means Orca does not know how the turn ended; it never implies success.
const outcomeUnknown = (): string => t('run.outcomeUnknown')

// A freshly launched agent sits idle at its prompt until the launch prompt is submitted, and Orca
// reports that as `done` with no outcome (seen on a real launch: done at +3 s, working at +5 s).
// A `done` without an outcome in this window is not the end of the run: a real end carries one.
const STARTUP_MS = 30_000
const startingUp = (run: Run, at: number): boolean => at - run.createdAt < STARTUP_MS

// What Orca lists now, read at startup (`readSnapshot`).
export type HostSnapshot = {
  // null when the list is unavailable or incomplete: a missing workspace then proves nothing.
  workspaceIds: ReadonlySet<string> | null
  // The terminals Orca lists in each workspace it could be asked about; others are absent.
  terminalsByWorkspace: ReadonlyMap<string, ReadonlySet<string>>
  // The state `agents.list` gives each of those terminals, by terminal id.
  terminalStates: ReadonlyMap<string, string>
}

export type RunTracker = {
  // Every method returns the same array when no run changed, and never touches a run that is not
  // `running` or `needs-you`: a finished or dismissed run stays as it is.
  onAgentStatus(runs: Run[], event: AgentStatusEvent): Run[]
  onWorkspaceRemoved(runs: Run[], event: WorkspaceRemovedEvent): Run[]
  // Replays the events that came before their launch result; call it after a run is recorded as
  // `running`.
  flush(runs: Run[]): Run[]
  reconcile(runs: Run[], snapshot: HostSnapshot): Run[]
}

const update = (runs: Run[], change: (run: Run) => Run): Run[] => {
  const next = runs.map(change)
  return next.some((run, index) => run !== runs[index]) ? next : runs
}

// A run that has a terminal is that terminal's alone. One that has only a workspace (a new
// workspace per run) takes the events of its agents. `workspaceListId` is the id the run holds.
const inWorkspace = (run: Run, ids: readonly (string | null | undefined)[]): boolean =>
  run.workspaceId !== undefined && ids.includes(run.workspaceId)

const matches = (run: Run, event: AgentStatusEvent): boolean =>
  run.terminalId === undefined
    ? inWorkspace(run, [event.workspaceListId, event.workspaceId])
    : event.terminalId === run.terminalId

// The main agent's verdict decides, not the top-level `state`, which also folds in the sub-agents'
// work: a sub-agent still working must not keep a finished run `running` and hold its rule. A host
// that sends no `mainAgent` has only the top-level state.
function stateOf(event: AgentStatusEvent): { state: RunState; message?: string } {
  const verdict = event.mainAgent
  const state = mapAgentStatus({ state: verdict?.state ?? event.state, outcome: verdict?.outcome })
  if (state !== 'failed') {
    return { state }
  }
  return verdict?.outcome === undefined
    ? { state: 'unknown', message: outcomeUnknown() }
    : { state, message: t('run.outcome', { outcome: verdict.outcome }) }
}

// Orca named the run's terminal: from now on its absence from `agents.list` means it is gone.
const reported = (run: Run): Run =>
  run.terminalId === undefined || run.reported ? run : { ...run, reported: true }

// A terminal Orca never named may simply not have reported yet (a new agent, or one that never
// does): its absence proves nothing. A false "gone" would start the rule's next agent alongside it.
const isGone = (run: Run, snapshot: HostSnapshot): boolean => {
  if (run.workspaceId === undefined) {
    return false
  }
  if (snapshot.workspaceIds && !snapshot.workspaceIds.has(run.workspaceId)) {
    return true
  }
  const terminals = snapshot.terminalsByWorkspace.get(run.workspaceId)
  return (
    run.terminalId !== undefined &&
    run.reported === true &&
    terminals !== undefined &&
    !terminals.has(run.terminalId)
  )
}

// What Orca lists for the run's terminal: still working or waiting for the person, or finished
// (then how it ended is not known).
function listedState(run: Run, snapshot: HostSnapshot, now: () => number): Run {
  const listed =
    run.terminalId === undefined ? undefined : snapshot.terminalStates.get(run.terminalId)
  if (listed === undefined) {
    return run
  }
  const seen = reported(run)
  if (listed === 'done') {
    return startingUp(seen, now()) ? seen : withState(seen, 'unknown', now(), outcomeUnknown())
  }
  const state = mapAgentStatus({ state: listed })
  return state === seen.state ? seen : withState(seen, state, now())
}

export function createRunTracker(now: () => number = Date.now): RunTracker {
  // The newest event applied to each live run, so a late old one cannot undo a newer one.
  const lastSeen = new Map<string, number>()
  let buffer: { event: AgentStatusEvent; at: number }[] = []

  function apply(runs: Run[], event: AgentStatusEvent): { runs: Run[]; matched: boolean } {
    let matched = false
    const next = update(runs, (run) => {
      if (!isLive(run) || !matches(run, event)) {
        return run
      }
      matched = true
      // Even a late event shows that Orca knows the terminal.
      const seen = reported(run)
      if (event.receivedAt < (lastSeen.get(run.id) ?? Number.NEGATIVE_INFINITY)) {
        return seen
      }
      lastSeen.set(run.id, event.receivedAt)
      const { state, message } = stateOf(event)
      if (state === 'unknown' && startingUp(seen, now())) {
        return seen
      }
      return state === seen.state && message === seen.message
        ? seen
        : withState(seen, state, now(), message)
    })
    for (const id of [...lastSeen.keys()]) {
      if (!next.some((run) => run.id === id && isLive(run))) {
        lastSeen.delete(id)
      }
    }
    return { runs: next, matched }
  }

  const fresh = () => buffer.filter((entry) => now() - entry.at < BUFFER_TTL_MS)

  return {
    onAgentStatus(runs, event) {
      const result = apply(runs, event)
      // Only while a launch is in flight can an unmatched event be its early news.
      if (!result.matched && runs.some((run) => run.state === 'launching')) {
        buffer = [...fresh(), { event, at: now() }].slice(-BUFFER_MAX)
      }
      return result.runs
    },

    onWorkspaceRemoved(runs, event) {
      const ids = [event.workspaceListId, event.workspaceId]
      return update(runs, (run) =>
        isLive(run) && inWorkspace(run, ids)
          ? withState(run, 'unknown', now(), t('run.workspaceRemoved'))
          : run
      )
    },

    flush(runs) {
      const pending = fresh()
      buffer = []
      let current = runs
      for (const entry of pending) {
        const result = apply(current, entry.event)
        current = result.runs
        if (!result.matched) {
          buffer.push(entry)
        }
      }
      return current
    },

    reconcile(runs, snapshot) {
      return update(runs, (run) => {
        if (run.state === 'launching') {
          return withState(run, 'unknown', now(), t('run.pluginStopped'))
        }
        if (!isLive(run)) {
          return run
        }
        if (isGone(run, snapshot)) {
          return withState(run, 'unknown', now(), t('run.terminalGone'))
        }
        return listedState(run, snapshot, now)
      })
    }
  }
}
