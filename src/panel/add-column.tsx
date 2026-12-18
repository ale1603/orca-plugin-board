import { useRef, useState } from 'react'
import { LIMITS } from '../shared/limits'
import { focusSoon, READ_ONLY_TEXT, type BoardActions } from './actions'
import { PlusIcon } from './icons'
import { InlineEdit } from './inline-edit'

// A quiet ghost column after the last one. It opens a field for the name: Enter adds the column,
// Escape closes it. The worker refuses a 51st column, and says so.
export function AddColumn({ actions }: { actions: BoardActions }) {
  const [adding, setAdding] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  if (adding) {
    return (
      <div className="add-column is-open">
        <InlineEdit
          className="field"
          initial=""
          label="New column name"
          placeholder="Column name"
          limit={{ what: 'The column name', max: LIMITS.columnName }}
          onSubmit={(name) => actions.act({ type: 'column.add', name })}
          onClose={(refocus) => {
            setAdding(false)
            if (refocus) {
              focusSoon(() => button.current)
            }
          }}
          tell={actions.tell}
        />
        <p className="quick-add-hint">Enter to add, Esc to cancel</p>
      </div>
    )
  }
  return (
    <div className="add-column">
      <button
        ref={button}
        type="button"
        className="icon-button add-column-button"
        aria-label="Add column"
        aria-disabled={actions.readOnly ? 'true' : undefined}
        title={actions.readOnly ? READ_ONLY_TEXT : 'Add column'}
        onClick={() => (actions.readOnly ? actions.tell(READ_ONLY_TEXT) : setAdding(true))}
      >
        <PlusIcon />
      </button>
    </div>
  )
}
