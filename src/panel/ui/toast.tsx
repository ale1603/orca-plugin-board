import { useEffect, useLayoutEffect, useReducer, useRef, useState } from 'react'
import { t } from '../../shared/i18n'
import { AlertIcon, CloseIcon } from '../icons'
import { EDGE } from './place'
import {
  holding,
  reduceToast,
  shownMessage,
  TOAST_MS,
  TOAST_START,
  type Message
} from './toast-state'

// The newest message about a change (a refusal, for one), at the foot of the panel. It goes after
// a few seconds unless the pointer or the focus is on it. The region is always there, so a screen
// reader hears each new message once, politely.
export function Toast({ message }: { message: Message | undefined }) {
  const [state, dispatch] = useReducer(reduceToast, TOAST_START)
  const shown = shownMessage(message, state)
  const held = holding(state)
  const toast = useRef<HTMLDivElement>(null)
  const [top, setTop] = useState(false)

  // Most messages answer something typed; a field at the foot of the panel (a quick add in a
  // full column) stays in view: the message then shows at the top.
  useLayoutEffect(() => {
    const height = toast.current?.offsetHeight
    const focus = document.activeElement
    if (shown && height !== undefined && focus instanceof HTMLElement && focus !== document.body) {
      setTop(focus.getBoundingClientRect().bottom > window.innerHeight - EDGE * 2 - height)
    }
  }, [shown])

  useEffect(() => {
    if (!shown || held) {
      return
    }
    const timer = setTimeout(() => dispatch({ type: 'expired', id: shown.id }), TOAST_MS)
    return () => clearTimeout(timer)
  }, [shown, held])

  return (
    <section
      className={top ? 'toast-region is-top' : 'toast-region'}
      aria-label={t('toast.label')}
      aria-live="polite"
      aria-relevant="additions text"
    >
      {shown ? (
        <div
          ref={toast}
          className="toast"
          onPointerEnter={() => dispatch({ type: 'hovered', on: true })}
          onPointerLeave={() => dispatch({ type: 'hovered', on: false })}
          onFocus={() => dispatch({ type: 'focused', on: true })}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) {
              dispatch({ type: 'focused', on: false })
            }
          }}
        >
          <span className="toast-icon">
            <AlertIcon />
          </span>
          <p className="toast-text" dir="auto">
            {shown.text}
          </p>
          <button
            type="button"
            className="icon-button toast-dismiss"
            aria-label={t('toast.dismiss')}
            onClick={() => dispatch({ type: 'dismissed', id: shown.id })}
          >
            <CloseIcon />
          </button>
        </div>
      ) : null}
    </section>
  )
}
