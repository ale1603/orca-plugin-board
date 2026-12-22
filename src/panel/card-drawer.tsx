import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { t } from '../shared/i18n'
import { LIMITS } from '../shared/limits'
import type { Card } from '../shared/types'
import { readOnlyText, type BoardActions } from './actions'
import { DescriptionEditor } from './description-editor'
import type { DescriptionSavers } from './description-saver'
import { ChevronDownIcon, CloseIcon } from './icons'
import { CharCount } from './inline-edit'
import { RunHistory } from './run-history'
import { cleanText, editOutcome, measure, type EditEnd } from './text-entry'
import { trapTab } from './ui/dialog'
import { Menu, type MenuItem } from './ui/menu'

type Props = {
  card: Card
  // A new object each time a card is opened: the drawer takes the focus then, even for the card
  // already open.
  opening: object
  actions: BoardActions
  savers: DescriptionSavers
  onClose(): void
}

// A card's details over the right of the board: its title, column, description and runs. Not
// modal, so the board stays usable and a click on another card shows that one; the keyboard stays
// inside until Escape closes it, and the parent gives the focus back to the card.
export function CardDrawer({ card, opening, actions, savers, onClose }: Props) {
  const drawer = useRef<HTMLElement>(null)
  const runs = useRef<HTMLElement>(null)
  const runsId = useId()

  useEffect(() => drawer.current?.focus({ preventScroll: true }), [opening])

  function onKeyDown(event: KeyboardEvent<HTMLElement>): void {
    const box = drawer.current
    // Events of anything portaled from here bubble through React too: only the drawer's own count.
    if (!box || !(event.target instanceof Node) || !box.contains(event.target)) {
      return
    }
    // Escape while composing text (an input method) cancels the composition, not the drawer.
    if (event.key === 'Escape' && !event.defaultPrevented && !event.nativeEvent.isComposing) {
      event.preventDefault()
      onClose()
    } else {
      trapTab(event, box)
    }
  }

  // As a drag to the end of that column does: the rules of the column queue runs for the card.
  // A menu, not a <select>: a select moves on every arrow key, queuing runs in each column passed.
  const columns: MenuItem[] = actions.board.columns.map((column) => ({
    label: column.name,
    off: column.id === card.columnId ? t('drawer.inThisColumn') : undefined,
    onSelect() {
      const toIndex = actions.board.cards.filter(
        (each) => each.columnId === column.id && each.id !== card.id
      ).length
      void actions.act({ type: 'card.move', cardId: card.id, toColumnId: column.id, toIndex })
    }
  }))
  const columnName = actions.board.columns.find((column) => column.id === card.columnId)?.name

  return (
    <section
      ref={drawer}
      className="drawer"
      role="dialog"
      aria-label={card.title}
      tabIndex={-1}
      data-drawer=""
      onKeyDown={onKeyDown}
    >
      <header className="drawer-header">
        <span className="drawer-label" aria-hidden="true">
          {t('drawer.column')}
        </span>
        <Menu
          label={t('drawer.columnMenu', { name: columnName ?? '' })}
          className="button is-small drawer-column"
          items={columns}
          locked={actions.readOnly ? { reason: readOnlyText(), tell: actions.tell } : undefined}
        >
          <span className="drawer-column-name">{columnName}</span>
          <ChevronDownIcon />
        </Menu>
        <button
          type="button"
          className="icon-button drawer-close"
          aria-label={t('drawer.close')}
          title={t('drawer.closeTitle')}
          onClick={onClose}
        >
          <CloseIcon />
        </button>
      </header>
      {/* Keyed by card: what is typed for one card never shows in another. */}
      <div key={card.id} className="drawer-body">
        <TitleField card={card} actions={actions} />
        {card.link ? (
          <p className="drawer-link" dir="auto">
            {card.link.ref}
            <span className="drawer-link-url">{card.link.url}</span>
          </p>
        ) : null}
        <DescriptionEditor cardId={card.id} savers={savers} readOnly={actions.readOnly} />
        <section ref={runs} className="drawer-section" tabIndex={-1} aria-labelledby={runsId}>
          <h3 id={runsId} className="drawer-heading">
            {t('drawer.runs')}
          </h3>
          <RunHistory cardId={card.id} actions={actions} root={runs} />
        </section>
      </div>
    </section>
  )
}

const TITLE_LIMIT = { tooLong: 'limit.cardTitle', max: LIMITS.title } as const

// The title, edited in place. Enter or leaving the field renames the card; Escape puts the title
// back (a second Escape closes the drawer). A title the worker refuses stays in the field.
function TitleField({ card, actions }: { card: Card; actions: BoardActions }) {
  // What is typed until it is sent or put back; otherwise the title as the board has it, so a
  // rename made elsewhere shows.
  const [draft, setDraft] = useState<string>()
  const [invalid, setInvalid] = useState(false)
  const countId = useId()
  const shown = draft ?? card.title

  function end(how: EditEnd): void {
    if (draft === undefined) {
      return
    }
    const outcome = editOutcome(draft, card.title, how, TITLE_LIMIT)
    if (outcome.kind === 'close') {
      setDraft(undefined)
      setInvalid(false)
    } else if (outcome.kind === 'stay') {
      setInvalid(true)
      if (outcome.problem) {
        actions.tell(outcome.problem)
      }
    } else {
      const sent = draft
      void actions
        .act({ type: 'card.rename', cardId: card.id, title: outcome.text })
        .then((taken) => taken && setDraft((now) => (now === sent ? undefined : now)))
    }
  }

  return (
    <div className="drawer-title-row">
      <textarea
        className="field drawer-title"
        rows={1}
        value={shown}
        readOnly={actions.readOnly}
        dir="auto"
        aria-label={t('card.titleLabel')}
        aria-invalid={invalid || undefined}
        aria-describedby={measure(shown, LIMITS.title).near ? countId : undefined}
        onChange={(event) => {
          setDraft(event.target.value)
          setInvalid(false)
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) {
            return
          }
          if (event.key === 'Enter') {
            // One line, however long it wraps.
            event.preventDefault()
            end('enter')
          } else if (
            event.key === 'Escape' &&
            draft !== undefined &&
            cleanText(draft) !== cleanText(card.title)
          ) {
            // Handled here: the drawer closes only on an Escape nobody used.
            event.preventDefault()
            setDraft(undefined)
            setInvalid(false)
          }
        }}
        // Also when the whole frame loses the focus: Orca may hide the panel next and close the
        // page without notice.
        onBlur={() => end('blur')}
      />
      <CharCount id={countId} text={shown} max={LIMITS.title} />
    </div>
  )
}
