export type Rect = { top: number; bottom: number; left: number; right: number }
export type Size = { width: number; height: number }

// Room kept between a popup and the edge of the panel.
export const EDGE = 8
const GAP = 4

// Where a menu opens: below its button with their right edges lined up, or above when there is
// no room below; always inside the panel, so a narrow sidebar never cuts it off.
export function placeMenu(anchor: Rect, menu: Size, view: Size): { top: number; left: number } {
  const below = anchor.bottom + GAP
  const above = anchor.top - GAP - menu.height
  const fitsBelow = below + menu.height <= view.height - EDGE
  const top = fitsBelow || above < EDGE ? below : above
  const left = anchor.right - menu.width
  return {
    top: clamp(top, EDGE, view.height - EDGE - menu.height),
    left: clamp(left, EDGE, view.width - EDGE - menu.width)
  }
}

// `low` wins when the room is too small for both.
const clamp = (value: number, low: number, high: number): number =>
  Math.max(low, Math.min(value, high))
