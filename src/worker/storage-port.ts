import { t, type MessageKey } from '../shared/i18n'

// The plugin's private key-value store, as the worker sees it: Orca's `orca.storage` as it is.
// A key that was never written reads as null.
export type StoragePort = {
  get(key: string): Promise<unknown>
  set(key: string, value: unknown): Promise<void>
  delete(key: string): Promise<void>
  keys(): Promise<string[]>
}

// `error` is a sentence for the person; `detail` is what the host said, for the log only.
export type Failure = { ok: false; error: string; detail?: string }

export const failure = (error: string, detail?: string): Failure =>
  detail === undefined ? { ok: false, error } : { ok: false, error, detail }

// Storage calls can reject; the stores turn that into a readable failure instead of throwing.
// `what` is a verb phrase ("read the saved board"), which the sentence around it needs in each
// language.
export const attemptText = (what: MessageKey): string => t('storage.failed', { what: t(what) })

export async function attempt<T>(
  what: MessageKey,
  action: () => Promise<T>
): Promise<{ ok: true; value: T } | Failure> {
  try {
    return { ok: true, value: await action() }
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    return failure(attemptText(what), reason)
  }
}
