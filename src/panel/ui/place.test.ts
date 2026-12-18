import { describe, expect, it } from 'vitest'
import { EDGE, placeMenu } from './place'

const view = { width: 320, height: 640 }
const menu = { width: 180, height: 120 }
const button = (left: number, top: number) => ({ left, right: left + 22, top, bottom: top + 22 })

describe('placeMenu', () => {
  it('opens below the button, right edges lined up', () => {
    expect(placeMenu(button(200, 40), menu, view)).toEqual({ top: 66, left: 42 })
  })

  it('never leaves the panel on the left or the right', () => {
    expect(placeMenu(button(10, 40), menu, view).left).toBe(EDGE)
    expect(placeMenu(button(400, 40), menu, view).left).toBe(320 - EDGE - 180)
  })

  it('opens above the button when there is no room below', () => {
    expect(placeMenu(button(200, 600), menu, view).top).toBe(600 - 4 - 120)
  })

  it('stays inside the panel when there is room neither above nor below', () => {
    const tall = { width: 180, height: 600 }
    const placed = placeMenu(button(200, 300), tall, view)
    expect(placed.top).toBeGreaterThanOrEqual(EDGE)
    expect(placed.top + tall.height).toBeLessThanOrEqual(640 - EDGE)
  })

  it('keeps the top edge in view for a menu taller than the panel', () => {
    expect(placeMenu(button(200, 300), { width: 180, height: 900 }, view).top).toBe(EDGE)
  })
})
