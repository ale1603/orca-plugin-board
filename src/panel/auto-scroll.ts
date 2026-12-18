// How near a scroll container's edge the pointer must be to scroll it, and the top speed, in CSS
// pixels and CSS pixels per frame.
export const EDGE = 40
export const MAX_SPEED = 16

// The scroll speed along one axis for a pointer at `position` over a container that runs from
// `start` to `end`: negative near the start, positive near the end, faster the nearer, full speed
// at or past the edge (the pointer may leave the frame while it carries a card), else 0. A zone is
// at most half the container, so a small one still scrolls both ways. Inside a zone it is at least
// one pixel, so scrolling never stalls on rounding.
export function edgeSpeed(
  position: number,
  start: number,
  end: number,
  edge = EDGE,
  max = MAX_SPEED
): number {
  const zone = Math.min(edge, (end - start) / 2)
  if (zone <= 0) {
    return 0
  }
  const towardStart = (start + zone - position) / zone
  const towardEnd = (position - end + zone) / zone
  if (towardStart > 0) {
    return -Math.ceil(max * Math.min(towardStart, 1))
  }
  return towardEnd > 0 ? Math.ceil(max * Math.min(towardEnd, 1)) : 0
}
