import { useState, type KeyboardEvent } from 'react'
import {
  afterRemoval,
  cardSelector,
  columnSelector,
  focusSoon,
  readOnlyText,
  type BoardActions
} from './actions'
import { t, tn } from '../shared/i18n'
import type { DropColumn } from './drag-slots'
import { isPreviewId } from './drop-target'
import { cardKey } from './shortcuts'
import { Dialog } from './ui/dialog'

// What a card offers besides being moved, shared by every card of the board.
export type CardEditing = {
  actions: BoardActions
  // The card whose title is being edited in place.
  renaming: string | undefined
  rename(cardId: string): void
  renamed(cardId: string, refocus: boolean): void
  askDelete(cardId: string): void
}

// Renaming and deleting cards: from a card's menu, or with F2 and Delete on a focused card. After
// a rename the focus goes back to the card; after a delete, to the card that took its place.
export function useCardEditing(actions: BoardActions, shown: readonly DropColumn[]) {
  const [renaming, setRenaming] = useState<string>()
  const [deleting, setDeleting] = useState<string>()
  const allowed = (cardId: string): boolean => {
    if (actions.readOnly) {
      actions.tell(readOnlyText())
    }
    return !actions.readOnly && !isPreviewId(cardId)
  }

  const editing: CardEditing = {
    actions,
    renaming,
    rename: (cardId) => allowed(cardId) && setRenaming(cardId),
    renamed(cardId, refocus) {
      setRenaming(undefined)
      if (refocus) {
        focusSoon(() => document.querySelector(cardSelector(cardId)))
      }
    },
    askDelete: (cardId) => allowed(cardId) && setDeleting(cardId)
  }

  // True when the key was a card's: F2, Delete, or the menu key.
  function onCardKey(event: KeyboardEvent<HTMLElement>): boolean {
    const target = event.target instanceof HTMLElement ? event.target : null
    const cardId = target?.dataset.cardId
    const key = cardId ? cardKey(event.nativeEvent) : undefined
    if (!target || !cardId || !key) {
      return false
    }
    event.preventDefault()
    if (key === 'menu') {
      target.querySelector<HTMLElement>('.card-menu')?.click()
      if (actions.readOnly) {
        actions.tell(readOnlyText())
      }
    } else if (key === 'rename') {
      editing.rename(cardId)
    } else {
      editing.askDelete(cardId)
    }
    return true
  }

  const card = actions.board.cards.find((entry) => entry.id === deleting)
  const dialog =
    deleting && card ? (
      <DeleteCardDialog
        title={card.title}
        queued={
          actions.board.runs.filter((run) => run.cardId === card.id && run.state === 'queued')
            .length
        }
        onClose={() => setDeleting(undefined)}
        onConfirm={() => {
          const ids = shown.find((column) => column.cardIds.includes(card.id))?.cardIds ?? []
          const next = afterRemoval(ids, card.id)
          void actions.act({ type: 'card.delete', cardId: card.id })
          setDeleting(undefined)
          focusSoon(() =>
            document.querySelector(
              next ? cardSelector(next) : `${columnSelector(card.columnId)} [data-quick-add]`
            )
          )
        }}
      />
    ) : null

  return { editing, onCardKey, dialog }
}

function DeleteCardDialog(props: {
  title: string
  queued: number
  onClose(): void
  onConfirm(): void
}) {
  return (
    <Dialog
      title={t('deleteCard.title')}
      description={
        <>
          <p className="dialog-quote" dir="auto">
            <span>{props.title}</span>
          </p>
          <p>
            {t('deleteCard.body')}
            {props.queued > 0
              ? ` ${tn(props.queued, 'deleteCard.queuedOne', 'deleteCard.queuedMany')}`
              : ''}
          </p>
        </>
      }
      onClose={props.onClose}
      actions={
        <>
          <button type="button" className="button" data-autofocus="" onClick={props.onClose}>
            {t('common.cancel')}
          </button>
          <button type="button" className="button is-danger" onClick={props.onConfirm}>
            {t('deleteCard.confirm')}
          </button>
        </>
      }
    />
  )
}
