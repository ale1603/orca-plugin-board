import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type RefObject
} from 'react'
import { createPortal } from 'react-dom'
import { placeMenu } from './place'

export type MenuItem = {
  label: string
  icon?: ReactNode
  danger?: boolean
  // Why the item is off right now; an item that is off says so and does nothing.
  off?: string
  onSelect(): void
}

type Props = {
  // The button's name, for example "Todo column actions".
  label: string
  className: string
  // What the button shows (an icon).
  children: ReactNode
  items: (MenuItem | 'separator')[]
  // Set when nothing can be done right now: the button says why instead of opening.
  locked?: { reason: string; tell(text: string): void }
  tabIndex?: number
}

type Start = 'first' | 'last'

const itemsIn = (menu: HTMLElement | null): HTMLElement[] =>
  menu ? [...menu.querySelectorAll<HTMLElement>('[role="menuitem"]')] : []

function placeBy(menu: HTMLElement | null, button: HTMLElement | null): void {
  if (menu && button) {
    // Its layout size: the opening animation scales it.
    const size = { width: menu.offsetWidth, height: menu.offsetHeight }
    const place = placeMenu(button.getBoundingClientRect(), size, {
      width: document.documentElement.clientWidth,
      height: document.documentElement.clientHeight
    })
    menu.style.translate = `${place.left}px ${place.top}px`
  }
}

// A button that opens a list of actions (WAI-ARIA menu button). The list is drawn over the page,
// inside the panel's edges. Arrow keys, Home and End move between the actions; Escape and Tab
// close it and give the focus back to the button; a press anywhere else closes it.
export function Menu({ label, className, children, items, locked, tabIndex }: Props) {
  const button = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState<Start>()
  const id = useId()
  const close = (refocus: boolean): void => {
    setOpen(undefined)
    if (refocus) {
      button.current?.focus()
    }
  }
  return (
    <>
      <button
        ref={button}
        type="button"
        className={className}
        tabIndex={tabIndex}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open !== undefined}
        aria-controls={open ? id : undefined}
        aria-disabled={locked ? 'true' : undefined}
        title={locked?.reason}
        onClick={() => (locked ? locked.tell(locked.reason) : setOpen(open ? undefined : 'first'))}
        onKeyDown={(event) => {
          if (!locked && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
            event.preventDefault()
            setOpen(event.key === 'ArrowUp' ? 'last' : 'first')
          }
        }}
      >
        {children}
      </button>
      {open
        ? createPortal(
            <Popup
              id={id}
              label={label}
              anchor={button}
              items={items}
              start={open}
              onClose={close}
            />,
            document.body
          )
        : null}
    </>
  )
}

type PopupProps = {
  id: string
  label: string
  anchor: RefObject<HTMLButtonElement | null>
  items: (MenuItem | 'separator')[]
  start: Start
  onClose(refocus: boolean): void
}

function Popup({ id, label, anchor, items, start, onClose }: PopupProps) {
  const menu = useRef<HTMLDivElement>(null)
  const closeRef = useRef(onClose)
  useEffect(() => {
    closeRef.current = onClose
  })

  useLayoutEffect(() => {
    placeBy(menu.current, anchor.current)
    const entries = itemsIn(menu.current)
    ;(start === 'last' ? entries.at(-1) : entries[0])?.focus({ preventScroll: true })
  }, [anchor, start])

  useEffect(() => {
    const stop = new AbortController()
    const options = { capture: true, signal: stop.signal }
    const outside = (target: EventTarget | null): boolean =>
      !(
        target instanceof Node &&
        (menu.current?.contains(target) || anchor.current?.contains(target))
      )
    const close = () => closeRef.current(false)
    // It follows its button when the board scrolls (bringing the button into view scrolls it
    // just after the menu opens) or the panel is resized.
    const follow = () => placeBy(menu.current, anchor.current)
    window.addEventListener('pointerdown', (event) => outside(event.target) && close(), options)
    window.addEventListener('scroll', (event) => outside(event.target) && follow(), options)
    window.addEventListener('resize', follow, options)
    window.addEventListener('blur', (event) => event.target === window && close(), options)
    return () => stop.abort()
  }, [anchor])

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    const entries = itemsIn(menu.current)
    const at = entries.findIndex((entry) => entry === document.activeElement)
    const count = entries.length
    const next: Record<string, HTMLElement | undefined> = {
      ArrowDown: entries[(at + 1) % count],
      ArrowUp: entries[(at - 1 + count) % count],
      Home: entries[0],
      End: entries.at(-1)
    }
    if (event.key in next) {
      next[event.key]?.focus()
    } else if (event.key === 'Escape' || event.key === 'Tab') {
      onClose(true)
    } else {
      return
    }
    event.preventDefault()
    event.stopPropagation()
  }

  return (
    <div ref={menu} id={id} className="menu" role="menu" aria-label={label} onKeyDown={onKeyDown}>
      {items.map((item, n) =>
        item === 'separator' ? (
          <div key={`separator-${n}`} role="separator" className="menu-separator" />
        ) : (
          <Item key={item.label} item={item} onClose={onClose} />
        )
      )}
    </div>
  )
}

function Item({ item, onClose }: { item: MenuItem; onClose(refocus: boolean): void }) {
  const hintId = useId()
  return (
    <button
      type="button"
      role="menuitem"
      tabIndex={-1}
      className={item.danger ? 'menu-item is-danger' : 'menu-item'}
      aria-disabled={item.off ? 'true' : undefined}
      aria-describedby={item.off ? hintId : undefined}
      onClick={() => {
        if (!item.off) {
          onClose(true)
          item.onSelect()
        }
      }}
    >
      <span className="menu-icon">{item.icon}</span>
      <span className="menu-text">
        <span className="menu-label">{item.label}</span>
        {item.off ? (
          // Said as the item's description, not as part of its name.
          <span id={hintId} className="menu-hint" aria-hidden="true">
            {item.off}
          </span>
        ) : null}
      </span>
    </button>
  )
}
