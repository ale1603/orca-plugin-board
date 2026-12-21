import type { BoardCommand } from '../src/shared/commands'
import type { CommandReply } from '../src/shared/protocol'
import type { BoardData, Run } from '../src/shared/types'
import { board } from '../src/shared/test-data'
import { BoardStore } from '../src/worker/board-store'
import type { HostPort } from '../src/worker/host-port'
import { BoardService } from '../src/worker/service'
import { createFakeHost, type FakeHost } from './fake-host'
import { createFakeSystem, type FakeSystem } from './fake-system'
import { FakeStorage } from './fake-storage'

type Options = {
  data?: BoardData
  storage?: FakeStorage
  host?: FakeHost
  system?: FakeSystem
  // How long Orca gets to answer the checks of live runs.
  snapshotMs?: number
  // Puts something between the service and the fake host's port.
  through?: (port: HostPort) => HostPort
}

// A service over a fake host and fake storage, with a clock that moves on every read (and by
// `advance`) and ids `id-1`, `id-2`, ... Everything the service reports (revisions pushed, log
// lines) is recorded.
export function createServiceHarness(options: Options = {}) {
  const storage = options.storage ?? new FakeStorage()
  const host = options.host ?? createFakeHost()
  const system = options.system ?? createFakeSystem()
  if (options.data) {
    storage.seed('board', options.data)
  }
  const pushed: number[] = []
  const logs: string[] = []
  let time = 1_000
  let ids = 0
  const service = new BoardService({
    store: new BoardStore(storage, { now: () => time }),
    host: options.through ? options.through(host.port) : host.port,
    system: system.port,
    changed: (revision) => pushed.push(revision),
    log: (message) => logs.push(message),
    now: () => (time += 1),
    newId: () => `id-${(ids += 1)}`,
    ...(options.snapshotMs === undefined ? {} : { snapshotMs: options.snapshotMs })
  })

  return {
    service,
    storage,
    host,
    system,
    pushed,
    logs,
    send: (command: BoardCommand): Promise<CommandReply> => service.command({ command }),
    // Moves the clock on by `ms`.
    advance(ms: number): void {
      time += ms
    },
    async data(): Promise<BoardData> {
      return (await service.load()).data
    },
    async runs(): Promise<Run[]> {
      return (await service.load()).data.runs
    },
    async runOf(cardId: string, ruleId: string): Promise<Run | undefined> {
      return (await service.load()).data.runs.findLast(
        (run) => run.cardId === cardId && run.ruleId === ruleId
      )
    }
  }
}

export type ServiceHarness = ReturnType<typeof createServiceHarness>

// Review holds one enabled rule that runs in an existing workspace, nothing else.
export const singleRuleBoard = (): BoardData => {
  const full = board()
  return {
    ...full,
    columns: full.columns.map((column) =>
      column.id === 'col-review' ? { ...column, rules: column.rules.slice(0, 1) } : column
    )
  }
}

export const moveToReview = (cardId: string): BoardCommand => ({
  type: 'card.move',
  cardId,
  toColumnId: 'col-review',
  toIndex: 0
})

// The saves of one page of the panel: its session id and its count.
export const page = (seq: number, session = 'page-1') => ({ session, seq })
