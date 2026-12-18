import { useEffect, type RefObject } from 'react'
import { focusesSearch, opensQuickAdd } from './shortcuts'

const TEXT_FIELDS = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])'

// The panel's own keys, wherever the focus is in it: Ctrl+F (Cmd+F) searches, and N opens the
// first column's quick add (see shortcuts.ts for when it does not).
export function useShortcuts(search: RefObject<HTMLInputElement | null>): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (focusesSearch(event)) {
        event.preventDefault()
        search.current?.focus()
        search.current?.select()
        return
      }
      const target = event.target instanceof Element ? event.target : null
      const context = {
        typing: target?.closest(TEXT_FIELDS) != null,
        overlay:
          document.querySelector('dialog[open], [role="menu"], .drawer:focus-within') !== null,
        dragging: document.querySelector('.board.is-dragging, .card.is-lifted') !== null
      }
      const first = document.querySelector<HTMLElement>('[data-quick-add]')
      if (first && opensQuickAdd(event, context)) {
        event.preventDefault()
        if (first instanceof HTMLInputElement) {
          first.focus()
        } else {
          first.click()
        }
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [search])
}
