import { Refusal } from '../shared/context'
import { entityId, hasControl, isRecord } from '../shared/fields'
import { t } from '../shared/i18n'
import { BUDGETS, LIMITS } from '../shared/limits'
import type { BoardData } from '../shared/types'
import { bytesOf } from './board-budget'
import { attempt, attemptText, failure, type Failure, type StoragePort } from './storage-port'

export const DESCRIPTION_PREFIX = 'desc:'

// Where a save comes from: the panel page that sent it (`session`, new on every page load) and
// its count of saves in that page. Counts of different sessions are never compared.
export type DescriptionOrder = { session: string; seq: number }

const noRoom = (): string => t('descStore.noRoom')
const unread = (): string => attemptText('storage.readDescription')

const isSeq = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0

function readText(value: unknown): string | undefined {
  if (!isRecord(value)) {
    return undefined
  }
  const { text } = value
  return typeof text === 'string' && text.length <= LIMITS.description ? text : undefined
}

function keyFor(cardId: string): { ok: true; key: string } | Failure {
  try {
    return { ok: true, key: DESCRIPTION_PREFIX + entityId(cardId, 'The card') }
  } catch (error) {
    if (error instanceof Refusal) {
      return failure(error.message)
    }
    throw error
  }
}

// Descriptions live under `desc:<cardId>` as { text }, apart from the board so a drag never
// rewrites text. Together they may take `BUDGETS.descriptions` bytes: the sizes are read once by
// `scan` and kept up to date by every write.
export class DescriptionStore {
  readonly #storage: StoragePort
  readonly #blocked: () => string | undefined
  readonly #sizes = new Map<string, number>()
  // The last save applied for each card, to drop one that arrives after a newer one of its page.
  readonly #applied = new Map<string, DescriptionOrder>()
  #total = 0
  #chain: Promise<unknown> = Promise.resolve()

  readonly #budget: number

  // `blocked` returns why writes are not allowed right now, or undefined when they are.
  constructor(
    storage: StoragePort,
    blocked: () => string | undefined,
    budget = BUDGETS.descriptions
  ) {
    this.#storage = storage
    this.#blocked = blocked
    this.#budget = budget
  }

  // Writes run one after another: each one checks the total and the order of the saves before it.
  #serial<T>(task: () => Promise<T>): Promise<T> {
    const result = this.#chain.then(task)
    this.#chain = result.catch(() => undefined)
    return result
  }

  #remember(key: string, bytes: number): void {
    this.#total += bytes - (this.#sizes.get(key) ?? 0)
    if (bytes === 0) {
      this.#sizes.delete(key)
    } else {
      this.#sizes.set(key, bytes)
    }
  }

  async get(cardId: string): Promise<{ ok: true; text: string } | Failure> {
    const named = keyFor(cardId)
    if (!named.ok) {
      return named
    }
    const read = await attempt('storage.readDescription', () => this.#storage.get(named.key))
    if (!read.ok) {
      return read
    }
    if (read.value === null || read.value === undefined) {
      // Orca answers null for a store it cannot read for a moment. A key the scan saw is there; so
      // is one listed now, and a store with a card in it is never empty (its board is a key).
      if (this.#sizes.has(named.key)) {
        return failure(unread())
      }
      const listed = await attempt('storage.readDescription', () => this.#storage.keys())
      return !listed.ok || listed.value.length === 0 || listed.value.includes(named.key)
        ? failure(unread())
        : { ok: true, text: '' }
    }
    const text = readText(read.value)
    return text === undefined ? failure(t('descStore.damaged')) : { ok: true, text }
  }

  // `applied` is false when a newer save of the same page got there first. A save that makes the
  // descriptions bigger than the budget is refused; one that makes them smaller never is.
  set(
    cardId: string,
    text: string,
    order: DescriptionOrder
  ): Promise<{ ok: true; applied: boolean } | Failure> {
    return this.#serial(async () => {
      const named = keyFor(cardId)
      if (!named.ok) {
        return named
      }
      const reason = this.#blocked()
      if (reason !== undefined) {
        return failure(reason)
      }
      if (hasControl(text, '\n\t')) {
        return failure(t('field.control', { what: t('subject.description') }))
      }
      if (text.length > LIMITS.description) {
        return failure(
          t('field.tooLong', { what: t('subject.description'), max: LIMITS.description })
        )
      }
      if (!isSeq(order.seq) || order.session === '') {
        return failure(t('descStore.badSeq'))
      }
      const last = this.#applied.get(cardId)
      if (last?.session === order.session && order.seq <= last.seq) {
        return { ok: true, applied: false }
      }
      const value = { text }
      const bytes = bytesOf(value)
      const before = this.#sizes.get(named.key) ?? 0
      if (bytes > before && this.#total - before + bytes > this.#budget) {
        return failure(noRoom())
      }
      const written = await attempt('storage.saveDescription', () =>
        this.#storage.set(named.key, value)
      )
      if (!written.ok) {
        return written
      }
      this.#remember(named.key, bytes)
      this.#applied.set(cardId, order)
      return { ok: true, applied: true }
    })
  }

  delete(cardId: string): Promise<{ ok: true } | Failure> {
    return this.#serial(async () => {
      const named = keyFor(cardId)
      if (!named.ok) {
        return named
      }
      const reason = this.#blocked()
      if (reason !== undefined) {
        return failure(reason)
      }
      const removed = await attempt('storage.deleteDescription', () =>
        this.#storage.delete(named.key)
      )
      if (!removed.ok) {
        return removed
      }
      this.#remember(named.key, 0)
      this.#applied.delete(cardId)
      return { ok: true }
    })
  }

  // Reads the size of every description there is, and with `prune` removes those whose card is not
  // on the board. Meant for startup, with the board just loaded: a card added after `data` was
  // read would lose its description here.
  scan(data: BoardData, prune: boolean): Promise<{ ok: true; removed: number } | Failure> {
    return this.#serial(async () => {
      const reason = this.#blocked()
      if (reason !== undefined) {
        return failure(reason)
      }
      const listed = await attempt('storage.listKeys', () => this.#storage.keys())
      if (!listed.ok) {
        return listed
      }
      const alive = new Set(data.cards.map((card) => DESCRIPTION_PREFIX + card.id))
      this.#sizes.clear()
      this.#total = 0
      let removed = 0
      for (const key of listed.value.filter((entry) => entry.startsWith(DESCRIPTION_PREFIX))) {
        const orphan = !alive.has(key)
        const step = await attempt(orphan && prune ? 'storage.deleteOld' : 'storage.readOne', () =>
          orphan && prune ? this.#storage.delete(key) : this.#storage.get(key)
        )
        if (!step.ok) {
          return step
        }
        if (orphan && prune) {
          removed += 1
        } else {
          this.#remember(key, bytesOf(step.value))
        }
      }
      return { ok: true, removed }
    })
  }
}
