import { describe, expect, it, vi } from 'vitest'
import type { BoardData } from '../shared/types'
import { board, run } from '../shared/test-data'
import { createLaunchHarness } from '../../test/launch-harness'
import { launchQueued, launchRun } from './launcher'
import { createRunTracker } from './run-tracker'

const nothingListed = {
  workspaceIds: null,
  terminalsByWorkspace: new Map<string, Set<string>>(),
  terminalStates: new Map<string, string>()
}

// A new worker over what was on disk when the old one died: startup reconciles first.
function restart(survived: BoardData) {
  const next = createLaunchHarness({
    ...survived,
    runs: createRunTracker(() => 9_000).reconcile(survived.runs, nothingListed)
  })
  return next
}

const twoRuns = () => board({ runs: [run(), run({ id: 'run-2', moveSeq: 2 })] })

describe('at most once', () => {
  it('does not start a run again after a crash between the Orca call and recording its result', async () => {
    const h = createLaunchHarness(twoRuns())
    h.host.crashNext('agentLaunch')
    void launchQueued(() => h.data, h.deps)
    await vi.waitFor(() => expect(h.host.calls).toHaveLength(1))
    expect(h.runById('run-1').state).toBe('launching')

    const after = restart(h.data)
    expect(after.runById('run-1')).toMatchObject({ state: 'unknown' })
    expect(after.runById('run-1').message).toContain('may or may not have started')

    await launchQueued(() => after.data, after.deps)
    // Only the second run starts: the crashed one is never launched again on its own.
    expect(after.host.calls).toHaveLength(1)
    expect(after.runById('run-1').state).toBe('unknown')
    expect(after.runById('run-2').state).toBe('running')
  })

  it('does not start a run again when the result could not be stored', async () => {
    const h = createLaunchHarness(twoRuns())
    const failingDisk = {
      ...h.deps,
      record: async (...args: Parameters<typeof h.deps.record>) => {
        if (args[0].state === 'running') {
          throw new Error('disk full')
        }
        return h.deps.record(...args)
      }
    }
    await expect(launchQueued(() => h.data, failingDisk)).rejects.toThrow('disk full')
    expect(h.host.calls).toHaveLength(1)
    expect(h.runById('run-1').state).toBe('launching')

    const after = restart(h.data)
    await launchQueued(() => after.data, after.deps)
    expect(after.host.calls).toHaveLength(1)
    expect(after.runById('run-1').state).toBe('unknown')
  })

  it('does not call Orca when the launching state could not be stored', async () => {
    const h = createLaunchHarness()
    const failingDisk = {
      ...h.deps,
      record: async () => {
        throw new Error('disk full')
      }
    }
    await expect(launchQueued(() => h.data, failingDisk)).rejects.toThrow('disk full')
    expect(h.host.calls).toHaveLength(0)
    expect(h.runById('run-1').state).toBe('queued')
  })

  it('starts a run once when two pumps race for it', async () => {
    const h = createLaunchHarness()
    await Promise.all([launchQueued(() => h.data, h.deps), launchQueued(() => h.data, h.deps)])
    expect(h.host.calls).toHaveLength(1)
    expect(h.runById('run-1').state).toBe('running')
  })
})

describe('a run changed by someone else while it launches', () => {
  it('stays dismissed when it was dismissed before Orca answered', async () => {
    const h = createLaunchHarness()
    const reply = h.host.holdNext('agentLaunch')
    const pump = launchQueued(() => h.data, h.deps)
    await vi.waitFor(() => expect(h.host.calls).toHaveLength(1))
    h.setRunState('run-1', 'dismissed')
    reply.release()
    await pump
    expect(h.runById('run-1').state).toBe('dismissed')
    expect(h.timeline).toContain('refused:running')
  })

  it('stays dismissed when the launch then fails', async () => {
    const h = createLaunchHarness()
    const reply = h.host.holdNext('agentLaunch')
    const pump = launchQueued(() => h.data, h.deps)
    await vi.waitFor(() => expect(h.host.calls).toHaveLength(1))
    h.setRunState('run-1', 'dismissed')
    reply.fail(new Error('too late'))
    await pump
    expect(h.runById('run-1').state).toBe('dismissed')
  })

  it('is not started when it was dismissed before its turn was recorded', async () => {
    const h = createLaunchHarness(board({ runs: [run({ state: 'dismissed' })] }))
    await launchRun(run({ state: 'queued' }), h.data, h.deps)
    expect(h.host.calls).toHaveLength(0)
    expect(h.runById('run-1').state).toBe('dismissed')
  })
})
