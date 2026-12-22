import type { BoardData } from '../shared/types'
import {
  cardElement,
  focusCard,
  glideInto,
  rectsIn,
  reducedMotion,
  scrollNearEdges
} from './drag-dom'
import { focusMove, keyboardMove, keyIntent } from './drag-keys'
import { everyFrame, followKeys, followPointer } from './drag-listeners'
import { columnsOf, placeAt, pointerTarget, slotOf, type DropColumn } from './drag-slots'
import { DRAG_TEXT, positionText, titleOf } from './drag-text'
import type { Drag, DragHost, DragOptions } from './drag-types'
import { moveFor, vanished } from './drop-target'

// Pressing these inside a card does what they do; it does not pick the card up.
const CONTROLS = 'button, a, input, textarea, select, [contenteditable]'

// Carrying cards with the pointer or the keyboard. It owns the window listeners of the drag under
// way and tells React what to draw through `host.show`.
export function createDragController(host: DragHost, initial: DragOptions) {
  let options = initial
  // The board and the overlay, attached by React.
  const main: { current: HTMLElement | null } = { current: null }
  const overlay: { current: HTMLDivElement | null } = { current: null }
  let drag: Drag | undefined
  let listening: AbortController | undefined
  let glide: Animation | undefined
  let refocus: string | undefined
  const pointer = { x: 0, y: 0 }
  // Where the card was grabbed, from its top left corner.
  const grip = { x: 0, y: 0 }

  const where = (current: Drag, columns = current.columns): string =>
    positionText(current.board, columns, current.cardId)
  const titleOfDrag = (current: Drag): string => titleOf(current.board, current.cardId)
  const fromColumn = (current: Drag): string | undefined =>
    slotOf(current.home, current.cardId)?.columnId

  function set(next: Drag | undefined): void {
    drag = next
    host.show(next)
  }

  function listen(): AbortSignal {
    listening?.abort()
    listening = new AbortController()
    return listening.signal
  }

  function stopListening(): void {
    listening?.abort()
    listening = undefined
  }

  function end(focus: boolean): void {
    const ended = drag
    stopListening()
    glide?.cancel()
    glide = undefined
    set(undefined)
    if (ended && focus) {
      refocus = ended.cardId
    }
  }

  function cancel(text?: string, focus = true): void {
    const current = drag
    if (current && !current.settling) {
      host.say(text ?? DRAG_TEXT.cancelled(titleOfDrag(current), where(current, current.home)))
      end(focus && current.keyboard)
    }
  }

  function pickUp(cardId: string, keyboard: boolean, width: number): boolean {
    const { board, shown: home } = options
    if (!slotOf(home, cardId)) {
      return false
    }
    const next: Drag = { cardId, keyboard, board, home, columns: home, width, settling: false }
    set(next)
    host.say(DRAG_TEXT.pickedUp(titleOf(board, cardId), where(next)))
    return true
  }

  function carry(columns: readonly DropColumn[]): void {
    if (!drag || columns === drag.columns) {
      return
    }
    set({ ...drag, columns })
    host.say(where(drag))
    if (drag.keyboard) {
      // Moved to another column the card is a new element: the focus follows it.
      refocus = drag.cardId
    }
  }

  // The pointer's slot, or home while it is outside every column.
  function aim(): void {
    if (drag && !drag.keyboard && !drag.settling) {
      const slot = pointerTarget(drag.columns, drag.cardId, pointer, rectsIn(main.current))
      carry(slot ? placeAt(drag.columns, drag.cardId, slot) : drag.home)
    }
  }

  function drop(): void {
    const current = drag
    if (!current || current.settling) {
      return
    }
    let columns = current.columns
    if (!current.keyboard) {
      // Aimed again where the pointer was released: the last move may not have been drawn yet.
      const slot = pointerTarget(columns, current.cardId, pointer, rectsIn(main.current))
      if (!slot) {
        cancel()
        return
      }
      columns = placeAt(columns, current.cardId, slot)
    }
    const { board, send } = options
    const over = slotOf(columns, current.cardId)?.columnId
    if (vanished(columnsOf(board), current.cardId, fromColumn(current), over)) {
      cancel(DRAG_TEXT.gone(titleOfDrag(current)))
      return
    }
    host.say(DRAG_TEXT.dropped(titleOfDrag(current), where(current, columns)))
    const move = moveFor(board, columns, current.cardId)
    if (move) {
      void send(move.command, move.preview)
    }
    if (move && !current.keyboard && !reducedMotion()) {
      stopListening()
      set({ ...current, columns, settling: true })
      return
    }
    end(current.keyboard)
  }

  function begin(pointerId: number, cardId: string, width: number): void {
    const signal = listening?.signal
    if (!signal || !pickUp(cardId, false, width)) {
      stopListening()
      return
    }
    try {
      // On the board, which stays mounted while the card moves between columns: the pointer keeps
      // coming here even outside the frame, and losing it cancels.
      main.current?.setPointerCapture(pointerId)
    } catch {
      // The pointer is already up; its pointerup or pointercancel follows.
    }
    window.getSelection()?.removeAllRanges()
    everyFrame(signal, () => {
      if (scrollNearEdges(main.current, pointer)) {
        aim()
      }
    })
  }

  function pointerDown(event: PointerEvent): void {
    const target = event.target instanceof Element ? event.target : null
    const card = target?.closest<HTMLElement>('[data-card-id]')
    const cardId = card?.dataset.cardId
    if (event.button !== 0 || !event.isPrimary || !card || !cardId || target?.closest(CONTROLS)) {
      return
    }
    if (drag?.settling) {
      // A quick next drag does not wait for the last one's glide.
      end(false)
    }
    if (drag || options.lock === 'read-only') {
      return
    }
    const box = card.getBoundingClientRect()
    Object.assign(pointer, { x: event.clientX, y: event.clientY })
    Object.assign(grip, { x: event.clientX - box.left, y: event.clientY - box.top })
    followPointer(event.pointerId, { ...pointer }, listen(), {
      moved(point, far) {
        Object.assign(pointer, point)
        if (drag) {
          placeOverlay()
          aim()
        } else if (far && options.lock === undefined) {
          // Not while a change is being saved: the drag starts once it is, if the pointer moves on.
          begin(event.pointerId, cardId, box.width)
        }
      },
      released(point) {
        Object.assign(pointer, point)
        return drag ? drop() : stopListening()
      },
      stopped: () => (drag ? cancel() : stopListening()),
      escaped() {
        const carrying = drag !== undefined
        cancel()
        return carrying
      }
    })
  }

  function keyDown(event: KeyboardEvent): void {
    const card = event.target instanceof HTMLElement ? event.target : null
    const cardId = card?.dataset.cardId
    const intent = keyIntent(event.key, false)
    if (drag || !cardId || !intent || event.altKey || event.ctrlKey || event.metaKey) {
      return
    }
    event.preventDefault()
    const { shown, lock, onOpen } = options
    if (intent === 'open') {
      onOpen(cardId)
    } else if (intent === 'focus') {
      const next = focusMove(shown, cardId, event.key)
      if (next) {
        focusCard(main.current, next)
      }
    } else if (lock) {
      host.say(lock === 'read-only' ? DRAG_TEXT.readOnly() : DRAG_TEXT.busy())
    } else if (pickUp(cardId, true, 0)) {
      followKeys(cardId, listen(), {
        key(key) {
          const used = keyIntent(key, true)
          if (used === 'move' && drag) {
            carry(keyboardMove(drag.columns, cardId, key))
          } else if (used === 'drop') {
            drop()
          } else if (used === 'cancel') {
            cancel()
          }
          return used !== undefined
        },
        // The card goes back, and the focus stays where it went.
        away: () => cancel(undefined, false)
      })
    }
  }

  function placeOverlay(): void {
    if (overlay.current && drag && !drag.settling) {
      overlay.current.style.translate = `${pointer.x - grip.x}px ${pointer.y - grip.y}px`
    }
  }

  // After each render: the focus follows a card that moved, the overlay follows the pointer, and a
  // dropped card's overlay glides into its slot.
  function rendered(): void {
    if (refocus !== undefined) {
      focusCard(main.current, refocus)
      refocus = undefined
    }
    placeOverlay()
    if (!drag?.settling || glide) {
      return
    }
    const slot = cardElement(main.current, drag.cardId)?.getBoundingClientRect()
    if (!overlay.current || !slot) {
      end(false)
      return
    }
    const settling = drag
    glide = glideInto(overlay.current, slot)
    glide.finished.then(
      () => drag === settling && end(false),
      () => undefined
    )
  }

  // The board changed under a drag (a push): a drag whose card or column went away ends cleanly.
  function boardChanged(board: BoardData): void {
    const current = drag
    if (current && !current.settling) {
      const over = slotOf(current.columns, current.cardId)?.columnId
      if (vanished(columnsOf(board), current.cardId, fromColumn(current), over)) {
        cancel(DRAG_TEXT.gone(titleOfDrag(current)))
      }
    }
  }

  function dispose(): void {
    stopListening()
    glide?.cancel()
    glide = undefined
    drag = undefined
  }

  return {
    main,
    overlay,
    update(next: DragOptions): void {
      options = next
    },
    pointerDown,
    keyDown,
    rendered,
    boardChanged,
    dispose
  }
}
