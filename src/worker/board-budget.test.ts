import { describe, expect, it } from 'vitest'
import { BUDGETS, LIMITS, ORCA_STORAGE } from '../shared/limits'
import { run } from '../shared/test-data'
import type { BoardData } from '../shared/types'
import { boardOfBytes, emptyBoard, finishedRuns } from '../../test/big-board'
import { bytesOf, fitBoard, type SaveKind } from './board-budget'

const SOFT = BUDGETS.boardSoft
const HARD = BUDGETS.boardHard
const MAX = ORCA_STORAGE.valueBytes

const fitted = (data: BoardData, kind: SaveKind): BoardData => {
  const result = fitBoard(data, kind)
  if (!result.ok) {
    throw new Error(result.error)
  }
  return result.data
}

describe('the room each kind of save may use', () => {
  it("is the soft budget for an add, the hard one for an edit and Orca's own cap for a run", () => {
    const at = (bytes: number) => boardOfBytes(emptyBoard(), bytes)
    const kinds: [SaveKind, number][] = [
      ['add', SOFT],
      ['edit', HARD],
      ['run', MAX]
    ]
    for (const [kind, room] of kinds) {
      // Whatever a save may leave is only what the room allows, to the byte.
      expect(fitBoard(at(room), kind)).toMatchObject({ ok: true })
      expect(fitBoard(at(room + 1), kind)).toMatchObject({ ok: false })
    }
  })

  it('refuses an add past the soft budget in words that say what to do, and an edit too', () => {
    const add = fitBoard(boardOfBytes(emptyBoard(), SOFT + 1), 'add')
    expect(add).toMatchObject({ ok: false, error: expect.stringContaining('The board is full') })
    const edit = fitBoard(boardOfBytes(emptyBoard(), HARD + 1), 'edit')
    expect(edit).toMatchObject({ ok: false, error: expect.stringContaining('too large') })
  })

  it('has the budgets in order, below what Orca allows for one value', () => {
    expect(SOFT).toBeLessThan(HARD)
    expect(HARD).toBeLessThan(MAX)
  })
})

describe('finished runs past the soft budget', () => {
  // A board of cards that is 100 bytes under the soft budget, and runs that go over it.
  const base = () => boardOfBytes(emptyBoard(), SOFT - 100)

  it('are dropped oldest first until the board fits, and no more than that', () => {
    const runs = finishedRuns(20, 100)
    const result = fitted({ ...base(), runs }, 'edit')
    expect(bytesOf(result)).toBeLessThanOrEqual(SOFT)
    const left = result.runs.map((entry) => entry.id)
    expect(left).toEqual(runs.slice(runs.length - left.length).map((entry) => entry.id))
    // One run fewer dropped would not have fitted.
    const oneMore = {
      ...result,
      runs: [runs[runs.length - left.length - 1] ?? run(), ...result.runs]
    }
    expect(bytesOf(oneMore)).toBeGreaterThan(SOFT)
  })

  it('are not dropped while the board fits', () => {
    const data = { ...boardOfBytes(emptyBoard(), SOFT - 20_000), runs: finishedRuns(20, 100) }
    expect(fitted(data, 'edit').runs).toHaveLength(20)
  })

  it('never include a run that is queued or in flight, though that leaves the board too big', () => {
    const open = (['queued', 'launching', 'running', 'needs-you'] as const).map((state, index) =>
      run({ id: `open-${index}`, attempt: 100 + index, state })
    )
    const data = { ...boardOfBytes(emptyBoard(), SOFT + 500), runs: [...finishedRuns(5), ...open] }
    expect(fitBoard(data, 'add')).toMatchObject({ ok: false })
    const edited = fitted(data, 'edit')
    expect(edited.runs.map((entry) => entry.id)).toEqual(open.map((entry) => entry.id))
  })

  it('let an add through once dropping them makes room', () => {
    const data = { ...base(), runs: finishedRuns(60, 100) }
    expect(bytesOf(data)).toBeGreaterThan(SOFT)
    expect(fitBoard(data, 'add')).toMatchObject({ ok: true })
  })
})

describe('the message of a run', () => {
  it('is cut to the limit, without splitting a character that takes two units', () => {
    const emoji = '😀'.repeat(LIMITS.runMessage)
    const data = { ...emptyBoard(), runs: [run({ state: 'failed', message: emoji })] }
    const message = fitted(data, 'run').runs[0]?.message ?? ''
    expect(message.length).toBeLessThanOrEqual(LIMITS.runMessage)
    expect(message).toBe('😀'.repeat(LIMITS.runMessage / 2))
  })

  it('is left alone when it is short', () => {
    const data = { ...emptyBoard(), runs: [run({ state: 'failed', message: 'Stopped.' })] }
    expect(fitted(data, 'run')).toBe(data)
  })
})
