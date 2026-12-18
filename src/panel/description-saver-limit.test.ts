import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LIMITS } from '../shared/limits'
import { createDescriptionSavers, SAVE_DELAY_MS } from './description-saver'

describe('description savers over the limit', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('send nothing on a pause while the text is too long, and again once it fits', async () => {
    const sent: string[] = []
    const savers = createDescriptionSavers({
      write: async (_cardId, text) => void sent.push(text),
      onError: () => undefined
    })
    const saver = savers.open('card-a')
    const tooLong = 'y'.repeat(LIMITS.description + 1)
    saver.edit(tooLong)
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS * 10)
    expect(sent).toEqual([])
    expect(saver.status()).toBe('dirty')
    expect(saver.unsaved()).toBe(tooLong)

    saver.edit(tooLong.slice(1))
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    expect(sent).toEqual([tooLong.slice(1)])
  })

  it('still try a flush of a text too long, so the person hears it was not saved', async () => {
    const reasons: unknown[] = []
    const savers = createDescriptionSavers({
      write: () => Promise.reject(new Error('too long')),
      onError: (_cardId, error) => void reasons.push(error)
    })
    const saver = savers.open('card-a')
    saver.edit('y'.repeat(LIMITS.description + 1))
    expect(await saver.flush()).toBe(false)
    expect(reasons).toHaveLength(1)
    expect(saver.status()).toBe('failed')
  })
})
