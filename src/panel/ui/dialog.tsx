import { useEffect, useId, useRef, type KeyboardEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

type Props = {
  title: ReactNode
  description?: ReactNode
  children?: ReactNode
  // The buttons, the one that does it last. The element marked `data-autofocus` gets the focus.
  actions: ReactNode
  onClose(): void
}

// What Tab can reach, in order. Of a group of radio buttons only the checked one is a stop.
const STOPS =
  'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea, [tabindex="0"]'

function stopsIn(box: HTMLElement): HTMLElement[] {
  return [...box.querySelectorAll<HTMLElement>(STOPS)].filter(
    (element) =>
      !(element instanceof HTMLInputElement && element.type === 'radio' && !element.checked)
  )
}

// Keeps Tab and Shift+Tab inside `box`: past its last stop to its first, and back. The box itself
// (focused when it opens) counts as before its first stop.
export function trapTab(event: KeyboardEvent<HTMLElement>, box: HTMLElement): void {
  if (event.key !== 'Tab') {
    return
  }
  const stops = stopsIn(box)
  const edge = event.shiftKey ? stops[0] : stops.at(-1)
  const active = document.activeElement
  if (active === edge || active === box || !box.contains(active)) {
    event.preventDefault()
    ;(event.shiftKey ? stops.at(-1) : stops[0])?.focus()
  }
}

// A modal dialog inside the panel (the frame has no alert or confirm). Opened over the page with
// the rest of it inert; Escape, a press on the backdrop or Cancel close it; Tab stays inside; the
// focus goes back to what opened it, unless that is gone by then.
export function Dialog({ title, description, children, actions, onClose }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const pressedBackdrop = useRef(false)
  const titleId = useId()
  const descriptionId = useId()

  useEffect(() => {
    const dialog = ref.current
    if (!dialog) {
      return
    }
    const opener = document.activeElement
    dialog.showModal()
    dialog.querySelector<HTMLElement>('[data-autofocus]')?.focus()
    return () => {
      dialog.close()
      if (opener instanceof HTMLElement && opener.isConnected) {
        opener.focus()
      }
    }
  }, [])

  return createPortal(
    <dialog
      ref={ref}
      className="dialog"
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
      onKeyDown={(event) => ref.current && trapTab(event, ref.current)}
      // The dialog element itself is only hit outside its panel: that is the backdrop.
      onPointerDown={(event) => {
        pressedBackdrop.current = event.target === event.currentTarget
      }}
      onClick={(event) => {
        if (pressedBackdrop.current && event.target === event.currentTarget) {
          onClose()
        }
      }}
    >
      <div className="dialog-panel">
        <h2 id={titleId} className="dialog-title">
          {title}
        </h2>
        {description ? (
          <div id={descriptionId} className="dialog-description">
            {description}
          </div>
        ) : null}
        {children}
        <div className="dialog-actions">{actions}</div>
      </div>
    </dialog>,
    document.body
  )
}
