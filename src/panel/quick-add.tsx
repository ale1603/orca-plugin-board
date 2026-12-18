import { useId, useRef, useState } from 'react'
import { LIMITS } from '../shared/limits'
import { columnSelector, focusSoon, READ_ONLY_TEXT, type BoardActions } from './actions'
import { PlusIcon } from './icons'
import { CharCount } from './inline-edit'
import {
  measure,
  QUICK_ADD_CLOSED,
  quickAddStep,
  tooLongText,
  type QuickAdd as QuickAddState,
  type QuickAddEvent
} from './text-entry'

const MAX = LIMITS.title

// Scrolls the column's list to its end, where a new card goes.
function showEnd(columnId: string): void {
  requestAnimationFrame(() => {
    const list = document.querySelector(`${columnSelector(columnId)} .card-list`)
    list?.scrollTo({ top: list.scrollHeight })
  })
}

// "Add card" at the foot of a column. It opens a field: Enter adds the card and keeps the field
// for the next one; Escape closes it; leaving it adds what was typed. `data-quick-add` is how the
// N key finds the first column's.
export function QuickAdd({
  columnId,
  columnName,
  actions
}: {
  columnId: string
  columnName: string
  actions: BoardActions
}) {
  const [state, setState] = useState(QUICK_ADD_CLOSED)
  // The state as of the last event, for events that come before React has drawn it (a blur
  // right after Escape must not add what Escape threw away).
  const current = useRef(QUICK_ADD_CLOSED)
  const focusOnMount = useRef(false)
  const countId = useId()
  const hintId = useId()

  function set(next: QuickAddState): void {
    current.current = next
    setState(next)
  }

  function step(event: QuickAddEvent): void {
    const next = quickAddStep(current.current, event, MAX)
    set(next.state)
    if (next.tooLong) {
      actions.tell(tooLongText('The card title', MAX))
    }
    if (next.create !== undefined) {
      add(next.create)
    }
  }

  function add(title: string): void {
    void actions.act({ type: 'card.add', columnId, title }).then((added) => {
      if (!added) {
        set(quickAddStep(current.current, { type: 'refused', title }, MAX).state)
      }
    })
    showEnd(columnId)
  }

  if (!state.open) {
    return (
      <div className="quick-add">
        <button
          type="button"
          className="quick-add-button"
          data-quick-add=""
          aria-label={`Add card to ${columnName}`}
          aria-disabled={actions.readOnly ? 'true' : undefined}
          title={actions.readOnly ? READ_ONLY_TEXT : undefined}
          onClick={() => {
            if (actions.readOnly) {
              actions.tell(READ_ONLY_TEXT)
            } else {
              focusOnMount.current = true
              step({ type: 'open' })
            }
          }}
        >
          <PlusIcon />
          Add card
        </button>
      </div>
    )
  }
  const { near, over } = measure(state.draft, MAX)
  return (
    <div className="quick-add is-open">
      <input
        ref={(element) => {
          if (element && focusOnMount.current) {
            focusOnMount.current = false
            element.focus()
          }
        }}
        className="field quick-add-field"
        data-quick-add=""
        value={state.draft}
        placeholder="Card title"
        aria-label={`New card in ${columnName}`}
        aria-invalid={over || undefined}
        aria-describedby={near ? `${hintId} ${countId}` : hintId}
        onChange={(event) => step({ type: 'typed', text: event.target.value })}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) {
            return
          }
          if (event.key === 'Enter') {
            event.preventDefault()
            step({ type: 'enter' })
          } else if (event.key === 'Escape') {
            event.preventDefault()
            event.stopPropagation()
            step({ type: 'escape' })
            focusSoon(() => document.querySelector(`${columnSelector(columnId)} [data-quick-add]`))
          }
        }}
        // Not when the whole frame loses the focus (another window): the field is still there after.
        onBlur={() => document.hasFocus() && step({ type: 'blur' })}
      />
      <p className="quick-add-hint">
        <span id={hintId}>Enter to add, Esc to close</span>
        <CharCount id={countId} text={state.draft} max={MAX} />
      </p>
    </div>
  )
}
