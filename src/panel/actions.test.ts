import { describe, expect, it } from 'vitest'
import { afterRemoval } from './actions'

describe('afterRemoval', () => {
  it('gives the next one, else the one before, else nothing', () => {
    expect(afterRemoval(['a', 'b', 'c'], 'b')).toBe('c')
    expect(afterRemoval(['a', 'b', 'c'], 'c')).toBe('b')
    expect(afterRemoval(['a'], 'a')).toBeUndefined()
  })

  it('gives nothing for an id that is not there', () => {
    expect(afterRemoval(['a', 'b'], 'z')).toBeUndefined()
  })
})
