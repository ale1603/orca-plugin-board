import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent
} from 'react'
import { t } from '../shared/i18n'
import type { Card, Run } from '../shared/types'
import { readOnlyText, type BoardActions } from './actions'
import { AddColumn } from './add-column'
import { useCardEditing } from './card-editing'
import { CardBody } from './card-view'
import { ColumnView } from './column-view'
import { ACTIVATE_PX } from './drag-listeners'
import { columnsOf } from './drag-slots'
import type { DragOptions } from './drag-types'
import { DRAG_TEXT } from './drag-text'
import { RulesDialog } from './rules-dialog'
import { runChip, type RunChip } from './run-view'
import { useCardDrag } from './use-card-drag'

const NO_RUNS: Run[] = []

function groupBy<T>(items: readonly T[], key: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>()
  for (const item of items) {
    const group = groups.get(key(item))
    if (group) {
      group.push(item)
    } else {
      groups.set(key(item), [item])
    }
  }
  return groups
}

type Props = DragOptions & {
  // A search is narrowing the cards shown (`shown`).
  filtering: boolean
  // The card drawer covers the whole board.
  inert: boolean
  actions: BoardActions
  // Whether a card is carried with the pointer, for what must not move the board meanwhile.
  onDragging(dragging: boolean): void
}

// The columns side by side; the row scrolls sideways when the sidebar is narrower than they are.
// Cards are carried with the pointer or the keyboard (see use-card-drag).
export function BoardView(props: Props) {
  const instructionsId = useId()
  const { board, columns, drag, announcement, tabStop, mainRef, overlayRef, ...handlers } =
    useCardDrag(props)
  const { editing, onCardKey, dialog } = useCardEditing(props.actions, props.shown)
  // The column whose rules are open.
  const [rulesOf, setRulesOf] = useState<string>()
  // Where the last press began and whether it went far since, to tell a click from a drag (one
  // that came back to where it began included).
  const pressed = useRef({ x: 0, y: 0, far: false })
  const { cardsById, chipOf, all } = useMemo(() => {
    const runsByCard = groupBy(board.runs, (run) => run.cardId)
    return {
      cardsById: new Map(board.cards.map((card) => [card.id, card])),
      chipOf: (cardId: string): RunChip =>
        runChip(board, runsByCard.get(cardId) ?? NO_RUNS, cardId),
      all: columnsOf(board)
    }
  }, [board])
  const openRules = (columnId: string): void =>
    props.actions.readOnly ? props.actions.tell(readOnlyText()) : setRulesOf(columnId)
  // Cards a search hides never move during a drag, so a column's total is what it shows plus them.
  const home = drag?.home ?? props.shown
  const hidden = (columnId: string): number =>
    (all.find((entry) => entry.id === columnId)?.cardIds.length ?? 0) -
    (home.find((entry) => entry.id === columnId)?.cardIds.length ?? 0)
  const describedBy = props.lock === 'read-only' ? undefined : instructionsId
  const carried = drag ? cardsById.get(drag.cardId) : undefined
  const pointerDrag = drag !== undefined && !drag.keyboard
  const classes = ['board', `is-${props.lock ?? 'ready'}`, pointerDrag ? 'is-dragging' : '']
  const { onDragging } = props
  useEffect(() => onDragging(pointerDrag), [onDragging, pointerDrag])

  function onKeyDown(event: KeyboardEvent<HTMLElement>): void {
    if (drag || !onCardKey(event)) {
      handlers.onKeyDown(event)
    }
  }

  const travelled = (event: PointerEvent<HTMLElement>): boolean =>
    Math.hypot(event.clientX - pressed.current.x, event.clientY - pressed.current.y) >= ACTIVATE_PX

  // A press on a card that never moved far enough to pick it up is a click: it opens the card.
  // Its controls (the menu, a rename field) keep their own clicks.
  function onClick(event: MouseEvent<HTMLElement>): void {
    const target = event.target instanceof Element ? event.target : null
    const cardId = target?.closest<HTMLElement>('[data-card-id]')?.dataset.cardId
    if (cardId && !pressed.current.far && !target?.closest('button, input, textarea, select')) {
      props.onOpen(cardId)
    }
  }

  return (
    <main
      ref={mainRef}
      className={classes.join(' ').trim()}
      aria-label={t('board.label')}
      inert={props.inert}
      onPointerDown={(event) => {
        pressed.current = { x: event.clientX, y: event.clientY, far: false }
        handlers.onPointerDown(event)
      }}
      onPointerMove={(event) => {
        if (event.buttons !== 0 && travelled(event)) {
          pressed.current.far = true
        }
      }}
      onClick={onClick}
      onKeyDown={onKeyDown}
      onFocus={handlers.onFocus}
    >
      <div className="board-row">
        <div className="board-columns" role="list" aria-label={t('board.columns')}>
          {board.columns.map((column, index) => {
            const ids = columns.find((entry) => entry.id === column.id)?.cardIds ?? []
            const total = ids.length + hidden(column.id)
            return (
              <ColumnView
                key={column.id}
                column={column}
                index={index}
                count={board.columns.length}
                cards={ids.flatMap((id): Card[] => {
                  const card = cardsById.get(id)
                  return card ? [card] : []
                })}
                // An empty column says "0" and "No cards", search or not.
                total={props.filtering && total > 0 ? total : undefined}
                chipOf={chipOf}
                tabStop={tabStop(column.id, ids)}
                drag={drag}
                describedBy={describedBy}
                editing={editing}
                onOpenRules={openRules}
              />
            )
          })}
        </div>
        <AddColumn actions={props.actions} />
      </div>
      {drag && !drag.keyboard && carried ? (
        <div
          ref={overlayRef}
          className="card-overlay"
          aria-hidden="true"
          style={{ width: drag.width }}
        >
          <CardBody card={carried} chip={chipOf(carried.id)} />
        </div>
      ) : null}
      <p id={instructionsId} hidden>
        {DRAG_TEXT.instructions()}
      </p>
      <p className="visually-hidden drag-live" aria-live="polite" aria-atomic="true">
        {announcement}
      </p>
      {dialog}
      {rulesOf ? (
        <RulesDialog
          columnId={rulesOf}
          actions={props.actions}
          onClose={() => setRulesOf(undefined)}
        />
      ) : null}
    </main>
  )
}
