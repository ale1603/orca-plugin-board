import type { OrcaWorker } from '../src/worker/orca-worker'
import { createFakeHost, type FakeHost } from './fake-host'
import { FakeStorage } from './fake-storage'

const viaJson = (value: unknown): unknown =>
  value === undefined ? undefined : JSON.parse(JSON.stringify(value))

type Options = {
  storage?: FakeStorage
  host?: FakeHost
  call?: OrcaWorker['host']['call']
  // Hears each post once it has crossed JSON.
  onPost?: (event: string, payload: unknown) => void
}

// The `orca` object a worker receives, over a fake storage and the fake host's events. Panel
// requests and answers cross JSON as they do in Orca, so a value that is not JSON shows up here.
export function createFakeOrca(options: Options = {}) {
  const storage = options.storage ?? new FakeStorage()
  const host = options.host ?? createFakeHost()
  const handlers = new Map<string, (input: unknown) => unknown>()
  const posts: { event: string; payload: unknown }[] = []
  const logs: string[] = []

  const orca: OrcaWorker = {
    log: (message) => logs.push(message),
    host: { call: options.call ?? (() => Promise.reject(new Error('No host call in this test.'))) },
    storage,
    panels: {
      handle(name, handler) {
        handlers.set(name, handler)
        return { dispose: () => void handlers.delete(name) }
      },
      post(event, payload) {
        const post = { event, payload: viaJson(payload) }
        posts.push(post)
        options.onPost?.(post.event, post.payload)
      }
    },
    events: host.events
  }

  return {
    orca,
    storage,
    host,
    handlers,
    posts,
    logs,
    // What a panel's `plugin.request` does: the input goes in as JSON, the answer comes out as JSON.
    async request(name: string, input?: unknown): Promise<unknown> {
      const handler = handlers.get(name)
      if (!handler) {
        throw new Error(`No handler named ${name}.`)
      }
      return viaJson(await handler(viaJson(input)))
    }
  }
}

export type FakeOrca = ReturnType<typeof createFakeOrca>
