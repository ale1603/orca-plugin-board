import type { Point } from './drag-slots'

// How far a pressed pointer moves before it picks the card up, so a click stays a click.
export const ACTIVATE_PX = 4

export type PointerHandlers = {
  // `far` once the pointer has moved far enough from where it was pressed to pick the card up.
  moved(point: Point, far: boolean): void
  released(point: Point): void
  // The pointer was lost (cancelled, its capture lost) or the frame lost the focus.
  stopped(): void
  // True when Escape was used (it then goes no further).
  escaped(): boolean
}

// Follows one pressed pointer through the window until `signal` aborts.
export function followPointer(
  pointerId: number,
  start: Point,
  signal: AbortSignal,
  on: PointerHandlers
): void {
  const options = { capture: true, signal }
  window.addEventListener(
    'pointermove',
    (event) => {
      if (event.pointerId === pointerId) {
        const far = Math.hypot(event.clientX - start.x, event.clientY - start.y) >= ACTIVATE_PX
        on.moved({ x: event.clientX, y: event.clientY }, far)
      }
    },
    options
  )
  window.addEventListener(
    'pointerup',
    (event) => {
      if (event.pointerId === pointerId) {
        on.released({ x: event.clientX, y: event.clientY })
      }
    },
    options
  )
  window.addEventListener('pointercancel', () => on.stopped(), options)
  window.addEventListener('lostpointercapture', () => on.stopped(), options)
  whenFrameBlurs(options, () => on.stopped())
  window.addEventListener(
    'keydown',
    (event) => {
      if (event.key === 'Escape' && on.escaped()) {
        event.preventDefault()
        event.stopPropagation()
      }
    },
    options
  )
}

export type KeyHandlers = {
  // True when the key was used (it then goes no further).
  key(key: string): boolean
  // The focus went to something else, a pointer was pressed, or the frame lost the focus.
  away(): void
}

// Follows a card carried with the keyboard until `signal` aborts. Listening on the window, before
// the page's own handlers, so a key that drops the card does not also reach the card at rest.
export function followKeys(cardId: string, signal: AbortSignal, on: KeyHandlers): void {
  const options = { capture: true, signal }
  window.addEventListener(
    'keydown',
    (event) => {
      if (!event.altKey && !event.ctrlKey && !event.metaKey && on.key(event.key)) {
        event.preventDefault()
        event.stopPropagation()
      }
    },
    options
  )
  window.addEventListener(
    'focusin',
    (event) => {
      if (!(event.target instanceof HTMLElement) || event.target.dataset.cardId !== cardId) {
        on.away()
      }
    },
    options
  )
  window.addEventListener('pointerdown', () => on.away(), options)
  whenFrameBlurs(options, () => on.away())
}

// The frame itself lost the focus. A capturing listener on the window also hears every element's
// blur, and a carried card blurs each time it is drawn in another column.
function whenFrameBlurs(options: AddEventListenerOptions, then: () => void): void {
  window.addEventListener('blur', (event) => event.target === window && then(), options)
}

// Calls `step` on every frame until `signal` aborts.
export function everyFrame(signal: AbortSignal, step: () => void): void {
  let frame = requestAnimationFrame(function tick() {
    step()
    frame = requestAnimationFrame(tick)
  })
  signal.addEventListener('abort', () => cancelAnimationFrame(frame))
}
