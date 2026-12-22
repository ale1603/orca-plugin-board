import { useRef, useState } from 'react'
import { t } from '../shared/i18n'
import { LIMITS } from '../shared/limits'
import { focusSoon, readOnlyText, type BoardActions } from './actions'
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
          label={t('addColumn.nameLabel')}
          placeholder={t('addColumn.placeholder')}
          limit={{ tooLong: 'limit.columnName', max: LIMITS.columnName }}
          onSubmit={(name) => actions.act({ type: 'column.add', name })}
          onClose={(refocus) => {
            setAdding(false)
            if (refocus) {
              focusSoon(() => button.current)
            }
          }}
          tell={actions.tell}
        />
        <p className="quick-add-hint">{t('addColumn.hint')}</p>
      </div>
    )
  }
  return (
    <div className="add-column">
      <button
        ref={button}
        type="button"
        className="icon-button add-column-button"
        aria-label={t('addColumn.add')}
        aria-disabled={actions.readOnly ? 'true' : undefined}
        title={actions.readOnly ? readOnlyText() : t('addColumn.add')}
        onClick={() => (actions.readOnly ? actions.tell(readOnlyText()) : setAdding(true))}
      >
        <PlusIcon />
      </button>
    </div>
  )
}
