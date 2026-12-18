import { useState } from 'react'
import type { Column } from '../shared/types'
import { columnSelector, focusSoon, READ_ONLY_TEXT, type BoardActions } from './actions'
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
    { label: 'Rename', icon: <PencilIcon />, onSelect: onRename },
    {
      label: 'Move left',
      icon: <ArrowLeftIcon />,
      off: index === 0 ? 'It is the first column.' : undefined,
      onSelect: () => move(index - 1)
    },
    {
      label: 'Move right',
      icon: <ArrowRightIcon />,
      off: index === count - 1 ? 'It is the last column.' : undefined,
      onSelect: () => move(index + 1)
    },
    ...(onOpenRules
      ? [{ label: 'Rules…', icon: <BoltIcon />, onSelect: () => onOpenRules(column.id) }]
      : []),
    'separator',
    {
      label: 'Delete column…',
      icon: <TrashIcon />,
      danger: true,
      off: count === 1 ? 'A board keeps at least one column.' : undefined,
      onSelect: () => setDeleting(true)
    }
  ]
  return (
    <>
      <Menu
        label={`${column.name} column actions`}
        className="icon-button column-menu"
        items={items}
        locked={actions.readOnly ? { reason: READ_ONLY_TEXT, tell: actions.tell } : undefined}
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
