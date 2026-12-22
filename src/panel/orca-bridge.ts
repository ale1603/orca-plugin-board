import { t } from '../shared/i18n'
import type { BoardPushes, BoardRequests } from '../shared/protocol'

type Disposable = { dispose(): void }

// The part of the frame API the panel uses, typed the way Orca's author typings type it.
export type FrameOrca = {
  // Orca's interface language as a BCP-47 tag; the typings say it is always there, so an Orca
  // that lacks it is covered by the browser's.
  locale?: string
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

// Orca's language, else the browser's.
export const frameLocale = (): string => globalThis.orca?.locale ?? navigator.language

export function request<K extends keyof BoardRequests>(
  name: K,
  input: BoardRequests[K]['input']
): Promise<BoardRequests[K]['output']> {
  const frame = globalThis.orca
  return frame
    ? frame.plugin.request(name, input, { timeoutMs: TIMEOUT_MS })
    : Promise.reject(new Error(t('bridge.notInOrca')))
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
      return t('bridge.timeout')
    case 'unavailable':
      return t('bridge.unavailable')
  }
  const message = field(error, 'message')
  return message !== undefined && message.trim() !== '' ? message : t('bridge.generic')
}
