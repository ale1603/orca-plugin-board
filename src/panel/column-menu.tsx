import { useState } from 'react'
import { t } from '../shared/i18n'
import type { Column } from '../shared/types'
import { columnSelector, focusSoon, readOnlyText, type BoardActions } from './actions'
import { DeleteColumnDialog } from './delete-column-dialog'
import { ArrowLeftIcon, ArrowRightIcon, BoltIcon, MoreIcon, PencilIcon, TrashIcon } from './icons'
import { Menu, type MenuItem } from './ui/menu'

type Props = {
  column: Column
  // Its place on the board, and how many columns there are.
  index: number
  count: number
  actions: BoardActions
  onRename(): void
  // The column's rules (the rules task); the item shows only when given.
  onOpenRules?: (columnId: string) => void
}

export const menuButtonOf = (columnId: string): Element | null =>
  document.querySelector(`${columnSelector(columnId)} .column-menu`)

// The "…" of a column header: rename, move left or right (columns are reordered here, not by
// dragging), and delete.
export function ColumnMenu({ column, index, count, actions, onRename, onOpenRules }: Props) {
  const [deleting, setDeleting] = useState(false)
  const move = (toIndex: number): void => {
    void actions.act({ type: 'column.move', columnId: column.id, toIndex })
    // Moving its column redraws the button elsewhere, which loses the focus.
    focusSoon(() => menuButtonOf(column.id))
  }
  const items: (MenuItem | 'separator')[] = [
    { label: t('menu.rename'), icon: <PencilIcon />, onSelect: onRename },
    {
      label: t('menu.moveLeft'),
      icon: <ArrowLeftIcon />,
      off: index === 0 ? t('menu.firstColumn') : undefined,
      onSelect: () => move(index - 1)
    },
    {
      label: t('menu.moveRight'),
      icon: <ArrowRightIcon />,
      off: index === count - 1 ? t('menu.lastColumn') : undefined,
      onSelect: () => move(index + 1)
    },
    ...(onOpenRules
      ? [{ label: t('menu.rules'), icon: <BoltIcon />, onSelect: () => onOpenRules(column.id) }]
      : []),
    'separator',
    {
      label: t('menu.deleteColumn'),
      icon: <TrashIcon />,
      danger: true,
      off: count === 1 ? t('menu.keepOneColumn') : undefined,
      onSelect: () => setDeleting(true)
    }
  ]
  return (
    <>
      <Menu
        label={t('menu.columnActions', { name: column.name })}
        className="icon-button column-menu"
        items={items}
        locked={actions.readOnly ? { reason: readOnlyText(), tell: actions.tell } : undefined}
      >
        <MoreIcon />
      </Menu>
      {deleting ? (
        <DeleteColumnDialog
          columnId={column.id}
          actions={actions}
          onClose={() => setDeleting(false)}
        />
      ) : null}
    </>
  )
}
