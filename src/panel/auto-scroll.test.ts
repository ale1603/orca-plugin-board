import { describe, expect, it } from 'vitest'
import { EDGE, MAX_SPEED, edgeSpeed } from './auto-scroll'

describe('edgeSpeed', () => {
  it('is zero away from the edges', () => {
    expect(edgeSpeed(500, 0, 1000)).toBe(0)
    expect(edgeSpeed(EDGE, 0, 1000)).toBe(0)
    expect(edgeSpeed(1000 - EDGE, 0, 1000)).toBe(0)
  })

  it('scrolls back near the start and forward near the end, faster the nearer', () => {
    expect(edgeSpeed(EDGE - 1, 0, 1000)).toBe(-1)
    expect(edgeSpeed(1000 - EDGE + 1, 0, 1000)).toBe(1)
    expect(edgeSpeed(5, 0, 1000)).toBeLessThan(edgeSpeed(30, 0, 1000))
    expect(edgeSpeed(995, 0, 1000)).toBeGreaterThan(edgeSpeed(970, 0, 1000))
    expect(edgeSpeed(0, 0, 1000)).toBe(-MAX_SPEED)
    expect(edgeSpeed(1000, 0, 1000)).toBe(MAX_SPEED)
  })

  it('stays at full speed past the edge, where the pointer may be outside the frame', () => {
    expect(edgeSpeed(-300, 0, 1000)).toBe(-MAX_SPEED)
    expect(edgeSpeed(4000, 0, 1000)).toBe(MAX_SPEED)
  })

  it('works on an offset container and shrinks the zones of a small one to half each', () => {
    expect(edgeSpeed(210, 200, 600)).toBeLessThan(0)
    expect(edgeSpeed(590, 200, 600)).toBeGreaterThan(0)
    expect(edgeSpeed(30, 0, 60)).toBe(0)
    expect(edgeSpeed(29, 0, 60)).toBeLessThan(0)
    expect(edgeSpeed(31, 0, 60)).toBeGreaterThan(0)
  })

  it('never scrolls a container with no size, and never beyond the top speed', () => {
    expect(edgeSpeed(0, 10, 10)).toBe(0)
    expect(edgeSpeed(0, 20, 10)).toBe(0)
    for (let position = -100; position <= 1100; position += 7) {
      expect(Math.abs(edgeSpeed(position, 0, 1000))).toBeLessThanOrEqual(MAX_SPEED)
    }
  })
})
