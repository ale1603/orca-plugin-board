import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { coalescePosts } from './changed-posts'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

function posts(gap = 100) {
  const sent: number[] = []
  return { sent, ...coalescePosts((revision) => sent.push(revision), gap) }
}

describe('the posts that tell the panel about a change', () => {
  it('send the first one at once', () => {
    const { sent, push } = posts()
    push(5)
    expect(sent).toEqual([5])
  })

  it('hold back those that come right after, and send only the newest when the pause ends', () => {
    const { sent, push } = posts()
    push(5)
    push(6)
    push(7)
    push(8)
    expect(sent).toEqual([5])
    vi.advanceTimersByTime(100)
    expect(sent).toEqual([5, 8])
  })

  it('wait again after that one, so a long burst stays under the rate Orca allows', () => {
    const { sent, push } = posts()
    for (let revision = 1; revision <= 1_000; revision += 1) {
      push(revision)
      vi.advanceTimersByTime(1)
    }
    vi.advanceTimersByTime(500)
    // One a hundred milliseconds, not a thousand; and the last revision always arrives.
    expect(sent.length).toBeLessThanOrEqual(11)
    expect(sent.at(-1)).toBe(1_000)
    expect(sent).toEqual(sent.toSorted((a, b) => a - b))
  })

  it('send the next one at once once the pause is over and nothing is waiting', () => {
    const { sent, push } = posts()
    push(1)
    vi.advanceTimersByTime(500)
    push(2)
    expect(sent).toEqual([1, 2])
  })

  it('post what is waiting on flush, and nothing twice', () => {
    const { sent, push, flush } = posts()
    push(1)
    push(2)
    flush()
    expect(sent).toEqual([1, 2])
    vi.advanceTimersByTime(1_000)
    flush()
    expect(sent).toEqual([1, 2])
  })
})
