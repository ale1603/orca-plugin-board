import { describe, expect, it } from 'vitest'
import { ORCA_STORAGE } from '../src/shared/limits'
import { FakeStorage } from './fake-storage'

// A string value whose compact JSON is exactly `bytes` long (the two quotes included).
const ofBytes = (bytes: number): string => 'x'.repeat(bytes - 2)

describe("the fake storage keeps to the caps Orca sets, in Orca's words", () => {
  it('refuses a value over 256 KiB of compact JSON, and takes one of exactly that', async () => {
    const storage = new FakeStorage()
    await storage.set('exact', ofBytes(ORCA_STORAGE.valueBytes))
    await expect(storage.set('over', ofBytes(ORCA_STORAGE.valueBytes + 1))).rejects.toThrow(
      `value exceeds ${ORCA_STORAGE.valueBytes} bytes`
    )
    expect(storage.values.has('over')).toBe(false)
  })

  it('counts bytes, not characters', async () => {
    const storage = new FakeStorage()
    const tooMany = '界'.repeat(Math.floor(ORCA_STORAGE.valueBytes / 3))
    await expect(storage.set('cjk', tooMany)).rejects.toThrow('value exceeds')
  })

  it('refuses a 1025th key, but lets a key that is there be written again', async () => {
    const storage = new FakeStorage()
    for (let index = 0; index < ORCA_STORAGE.keys; index += 1) {
      await storage.set(`key-${index}`, 1)
    }
    await expect(storage.set('one-more', 1)).rejects.toThrow(
      `storage exceeds the ${ORCA_STORAGE.keys}-key limit`
    )
    await storage.set('key-0', 2)
    await storage.delete('key-1')
    await storage.set('one-more', 1)
  })

  it('refuses a store whose whole pretty-printed file would pass 5 MiB, and a delete makes room', async () => {
    const storage = new FakeStorage()
    const each = ofBytes(ORCA_STORAGE.valueBytes - 1_000)
    let kept = 0
    for (;;) {
      try {
        await storage.set(`part-${kept}`, each)
        kept += 1
      } catch (error) {
        expect(String(error)).toContain(`storage exceeds ${ORCA_STORAGE.totalBytes} bytes`)
        break
      }
    }
    expect(kept).toBeGreaterThan(15)
    expect(kept).toBeLessThan(21)
    expect(storage.totalBytes()).toBeLessThanOrEqual(ORCA_STORAGE.totalBytes)
    await storage.delete('part-0')
    await storage.set('part-again', each)
  })

  it('measures the total as Orca does: the whole store, pretty-printed with two spaces', async () => {
    const storage = new FakeStorage()
    await storage.set('a', { list: [1, 2], text: 'x' })
    await storage.set('b', 'y')
    expect(storage.totalBytes()).toBe(
      Buffer.byteLength(JSON.stringify({ a: { list: [1, 2], text: 'x' }, b: 'y' }, null, 2))
    )
    await storage.delete('a')
    expect(storage.totalBytes()).toBe(Buffer.byteLength(JSON.stringify({ b: 'y' }, null, 2)))
    await storage.delete('b')
    expect(storage.totalBytes()).toBe(Buffer.byteLength('{}'))
  })

  it('refuses a field set to undefined, which Orca would get as it is', async () => {
    const storage = new FakeStorage()
    await expect(
      storage.set('board', { runs: [{ id: 'run-1', message: undefined }] })
    ).rejects.toThrow('value.runs.0.message is undefined')
  })

  it('refuses a key over 256 characters', async () => {
    await expect(new FakeStorage().set('k'.repeat(257), 1)).rejects.toThrow('key is too long')
  })
})
