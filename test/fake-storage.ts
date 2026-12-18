import { ORCA_STORAGE } from '../src/shared/limits'
import type { StoragePort } from '../src/worker/storage-port'

export type StorageCall = { op: 'get' | 'set' | 'delete' | 'keys'; key?: string; failed: boolean }

// Storage holds JSON and nothing is shared with the caller.
const jsonCopy = (value: unknown): unknown =>
  value === undefined ? null : JSON.parse(JSON.stringify(value))

// Orca's worker talks to its host by structured clone, so a field set to undefined reaches Orca's
// JSON check as it is and is refused; JSON.stringify alone would drop it quietly.
function undefinedAt(value: unknown, path = 'value'): string | undefined {
  if (value === undefined) {
    return path
  }
  if (typeof value !== 'object' || value === null) {
    return undefined
  }
  for (const [key, entry] of Object.entries(value)) {
    const found = undefinedAt(entry, `${path}.${key}`)
    if (found !== undefined) {
      return found
    }
  }
  return undefined
}

const bytesOf = (text: string): number => Buffer.byteLength(text, 'utf8')

const isWrite = (op: StorageCall['op']): boolean => op === 'set' || op === 'delete'

// Stands in for Orca's plugin storage: values are JSON copies, a missing key reads as null,
// every call is recorded, and calls can be made to fail. It refuses what Orca refuses, with
// Orca's own words (plugin-storage-store.ts): a value over 256 KiB of compact JSON, more than 1024
// keys, and a store whose whole pretty-printed file would pass 5 MiB.
export class FakeStorage implements StoragePort {
  readonly values = new Map<string, unknown>()
  // Each key's share of that file, so the total is kept without printing everything again.
  readonly #shares = new Map<string, number>()
  #shareTotal = 0
  readonly calls: StorageCall[] = []
  // Decides per call whether it rejects. Set it directly or use `failNthWrite` / `failReads`.
  failWhen: (call: Pick<StorageCall, 'op' | 'key'>) => boolean = () => false
  // Decides per read whether it is answered as Orca answers one of a file it cannot read for a
  // moment: `get` null, `keys` none.
  blankWhen: (call: Pick<StorageCall, 'op' | 'key'>) => boolean = () => false
  readonly #holds: { op: StorageCall['op']; key: string | undefined; gate: Promise<void> }[] = []

  // Puts a value in without recording a call.
  seed(key: string, value: unknown): this {
    this.#keep(key, jsonCopy(value))
    return this
  }

  // What the whole stored file weighs now: "{", the entries, "}".
  totalBytes(): number {
    return this.#shareTotal + 2 * this.#shares.size + 2
  }

  // The bytes Orca counts for one value (compact JSON).
  valueBytes(key: string): number {
    return bytesOf(JSON.stringify(this.values.get(key)))
  }

  #keep(key: string, value: unknown): void {
    const share = bytesOf(JSON.stringify({ [key]: value }, null, 2)) - 4
    this.#shareTotal += share - (this.#shares.get(key) ?? 0)
    this.#shares.set(key, share)
    this.values.set(key, value)
  }

  #check(key: string, value: unknown): void {
    if (key.length > ORCA_STORAGE.keyLength) {
      throw new Error('key is too long')
    }
    const hole = undefinedAt(value)
    if (hole !== undefined) {
      throw new Error(`value is not JSON-serializable (${hole} is undefined)`)
    }
    if (bytesOf(JSON.stringify(value)) > ORCA_STORAGE.valueBytes) {
      throw new Error(`value exceeds ${ORCA_STORAGE.valueBytes} bytes`)
    }
    if (!this.values.has(key) && this.values.size >= ORCA_STORAGE.keys) {
      throw new Error(`storage exceeds the ${ORCA_STORAGE.keys}-key limit`)
    }
    const share = bytesOf(JSON.stringify({ [key]: value }, null, 2)) - 4
    const after =
      this.totalBytes() - (this.#shares.get(key) ?? 0) + share + (this.values.has(key) ? 0 : 2)
    if (after > ORCA_STORAGE.totalBytes) {
      throw new Error(`storage exceeds ${ORCA_STORAGE.totalBytes} bytes`)
    }
  }

  // The nth write (set or delete) from now on rejects, once.
  failNthWrite(nth: number): void {
    let seen = 0
    this.failWhen = ({ op }) => {
      seen += isWrite(op) ? 1 : 0
      return isWrite(op) && seen === nth
    }
  }

  // The next call of `op` (on `key`, when given) waits, after it is recorded, until released.
  holdNext(op: StorageCall['op'], key?: string): { release(): void } {
    let release = () => {}
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    this.#holds.push({ op, key, gate })
    return { release }
  }

  failReads(): void {
    this.failWhen = ({ op }) => !isWrite(op)
  }

  writes(): StorageCall[] {
    return this.calls.filter((call) => isWrite(call.op))
  }

  async get(key: string): Promise<unknown> {
    await this.#enter({ op: 'get', key })
    return this.blankWhen({ op: 'get', key }) ? null : jsonCopy(this.values.get(key))
  }

  async set(key: string, value: unknown): Promise<void> {
    await this.#enter({ op: 'set', key })
    this.#check(key, value)
    this.#keep(key, jsonCopy(value))
  }

  async delete(key: string): Promise<void> {
    await this.#enter({ op: 'delete', key })
    this.#shareTotal -= this.#shares.get(key) ?? 0
    this.#shares.delete(key)
    this.values.delete(key)
  }

  async keys(): Promise<string[]> {
    await this.#enter({ op: 'keys' })
    return this.blankWhen({ op: 'keys' }) ? [] : [...this.values.keys()]
  }

  // Yields once, so overlapping calls from the code under test can really interleave.
  async #enter(call: Pick<StorageCall, 'op' | 'key'>): Promise<void> {
    const failed = this.failWhen(call)
    this.calls.push({ ...call, failed })
    const held = this.#holds.findIndex(
      (hold) => hold.op === call.op && (hold.key === undefined || hold.key === call.key)
    )
    if (held >= 0) {
      await this.#holds.splice(held, 1)[0]?.gate
    }
    await Promise.resolve()
    if (failed) {
      throw new Error('The storage rejected the call.')
    }
  }
}
