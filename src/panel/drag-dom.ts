import { edgeSpeed } from './auto-scroll'
import { HALF_GUTTER, type Box, type Point, type Rects } from './drag-slots'

// The board's elements, found by the ids they carry: `data-column-id` on a column (the whole of
// it is a drop area) and `data-card-id` on a card. The drag overlay carries neither.

const find = (main: HTMLElement | null, attribute: string, id: string): HTMLElement | undefined =>
  main?.querySelector<HTMLElement>(`[${attribute}="${CSS.escape(id)}"]`) ?? undefined

export const cardElement = (main: HTMLElement | null, cardId: string): HTMLElement | undefined =>
  find(main, 'data-card-id', cardId)

// The open card drawer covers the right of the board (it is the board's sibling): what lies
// under it can be neither dropped on nor scrolled.
const drawerLeft = (main: HTMLElement | null): number =>
  main?.parentElement?.querySelector('[data-drawer]')?.getBoundingClientRect().left ?? Infinity

// The part of a column left of the drawer, less the gutter `pointerTarget` adds, so a release
// over the drawer is in no column and cancels.
function uncovered(box: DOMRect | undefined, edge: number): Box | undefined {
  if (!box || box.left >= edge) {
    return undefined
  }
  const { top, bottom, left } = box
  return { top, bottom, left, right: Math.min(box.right, edge - HALF_GUTTER) }
}

export function rectsIn(main: HTMLElement | null): Rects {
  const edge = drawerLeft(main)
  return {
    column: (id) => uncovered(find(main, 'data-column-id', id)?.getBoundingClientRect(), edge),
    card: (id) => cardElement(main, id)?.getBoundingClientRect()
  }
}

export function focusCard(main: HTMLElement | null, cardId: string): void {
  const card = cardElement(main, cardId)
  card?.focus({ preventScroll: true })
  card?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
}

// Scrolls the board sideways, and the card list of the column under the pointer up or down, while
// the pointer is near their edges. The board's right edge is the drawer's left one while it is
// open. True when anything scrolled.
export function scrollNearEdges(main: HTMLElement | null, pointer: Point): boolean {
  if (!main) {
    return false
  }
  const box = main.getBoundingClientRect()
  const right = Math.min(box.right, drawerLeft(main))
  const left = main.scrollLeft
  main.scrollLeft += edgeSpeed(pointer.x, box.left, right)
  const column = [...main.querySelectorAll<HTMLElement>('[data-column-id]')].find((entry) => {
    const rect = entry.getBoundingClientRect()
    return pointer.x >= rect.left && pointer.x <= Math.min(rect.right, right)
  })
  const list = column?.querySelector<HTMLElement>('.card-list')
  const top = list?.scrollTop
  if (list) {
    const rect = list.getBoundingClientRect()
    list.scrollTop += edgeSpeed(pointer.y, rect.top, rect.bottom)
  }
  return main.scrollLeft !== left || list?.scrollTop !== top
}

export const reducedMotion = (): boolean =>
  window.matchMedia('(prefers-reduced-motion: reduce)').matches

// The overlay of a dropped card glides into the slot it landed in.
export const glideInto = (overlay: HTMLElement, slot: Box): Animation =>
  overlay.animate([{ translate: `${slot.left}px ${slot.top}px`, scale: '1' }], {
    duration: 150,
    easing: 'cubic-bezier(0.2, 0, 0, 1)',
    fill: 'forwards'
  })
