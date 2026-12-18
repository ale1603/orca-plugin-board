import type { BoardData, Run, RunState } from '../src/shared/types'
import { board, run } from '../src/shared/test-data'
import type { LauncherDeps } from '../src/worker/launcher'
import { createFakeHost } from './fake-host'

// An in-memory board for the launcher: `record` writes straight into `data`, which is what
// would be on disk after a crash, since a write only resolves once it is durable.
export function createLaunchHarness(initial: BoardData = board({ runs: [run()] })) {
  let data = initial
  const timeline: string[] = []
  const host = createFakeHost({ timeline })
  const descriptions = new Map<string, string>()

  const record = async (next: Run, expected: RunState): Promise<boolean> => {
    const current = data.runs.find((entry) => entry.id === next.id)
    if (current?.state !== expected) {
      timeline.push(`refused:${next.state}`)
      return false
    }
    data = { ...data, runs: data.runs.map((entry) => (entry.id === next.id ? next : entry)) }
    timeline.push(`record:${next.state}`)
    return true
  }

  const deps: LauncherDeps = {
    host: host.port,
    record,
    loadDescription: async (cardId) => descriptions.get(cardId) ?? '',
    now: () => 5_000
  }

  return {
    host,
    deps,
    timeline,
    descriptions,
    get data() {
      return data
    },
    set data(next: BoardData) {
      data = next
    },
    setRunState(id: string, state: RunState) {
      data = {
        ...data,
        runs: data.runs.map((entry) => (entry.id === id ? { ...entry, state } : entry))
      }
    },
    runById(id: string): Run {
      const found = data.runs.find((entry) => entry.id === id)
      if (!found) {
        throw new Error(`No run ${id}`)
      }
      return found
    }
  }
}

export type LaunchHarness = ReturnType<typeof createLaunchHarness>
