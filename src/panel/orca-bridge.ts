import type { BoardPushes, BoardRequests } from '../shared/protocol'

type Disposable = { dispose(): void }

// The part of the frame API the panel uses, typed the way Orca's author typings type it.
export type FrameOrca = {
  plugin: {
    // Rejects with an error that has a `code` (`timeout`, `unavailable`, or the one the worker
    // threw) and a message.
    request<K extends keyof BoardRequests>(
      name: K,
      input: BoardRequests[K]['input'],
      options?: { timeoutMs?: number }
    ): Promise<BoardRequests[K]['output']>
    on<E extends keyof BoardPushes>(
      event: E,
      handler: (payload: BoardPushes[E]) => void
    ): Disposable
  }
}

declare global {
  // Orca's frame shell defines it before any plugin code runs.
  var orca: FrameOrca | undefined
}

// Orca's default. The first load can wait for the worker to start and check its runs.
const TIMEOUT_MS = 30_000

const NOT_IN_ORCA = 'The board runs only inside Orca.'

export function request<K extends keyof BoardRequests>(
  name: K,
  input: BoardRequests[K]['input']
): Promise<BoardRequests[K]['output']> {
  const frame = globalThis.orca
  return frame
    ? frame.plugin.request(name, input, { timeoutMs: TIMEOUT_MS })
    : Promise.reject(new Error(NOT_IN_ORCA))
}

// Returns the function that stops listening.
export function onBoardChanged(handler: (push: BoardPushes['board.changed']) => void): () => void {
  const subscription = globalThis.orca?.plugin.on('board.changed', handler)
  return () => subscription?.dispose()
}

// Orca's rejections carry `code` and `message`; they need not be `Error` instances.
const field = (error: unknown, key: 'code' | 'message'): string | undefined => {
  const value: unknown = typeof error === 'object' && error !== null && Reflect.get(error, key)
  return typeof value === 'string' ? value : undefined
}

export const errorCode = (error: unknown): string | undefined => field(error, 'code')

// The worker's refusals are already sentences for the person; Orca's own codes are not.
export function errorText(error: unknown): string {
  switch (errorCode(error)) {
    case 'timeout':
      return 'The board did not answer in time.'
    case 'unavailable':
      return 'The board could not start. Reopen the panel to try again.'
  }
  const message = field(error, 'message')
  return message !== undefined && message.trim() !== ''
    ? message
    : 'Something went wrong. Try again.'
}
