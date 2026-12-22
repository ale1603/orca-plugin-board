import { useId, useState } from 'react'
import { t, tn } from '../shared/i18n'
import { LIMITS } from '../shared/limits'
import type { Card, Column } from '../shared/types'
import { focusSoon } from './actions'
import type { CardEditing } from './card-editing'
import { CardView } from './card-view'
import { ColumnMenu, menuButtonOf } from './column-menu'
import type { Drag } from './drag-types'
import { BoltIcon } from './icons'
import { InlineEdit } from './inline-edit'
import { QuickAdd } from './quick-add'
import type { RunChip } from './run-view'

type Props = {
  column: Column
  // Its place on the board, and how many columns there are.
  index: number
  count: number
  // In the order shown: while a card is carried, with that card at the slot it would land in.
  // While searching, only the cards that match.
  cards: Card[]
  // All of the column's cards, while a search hides some (undefined otherwise, and for none).
  total: number | undefined
  chipOf: (cardId: string) => RunChip
  tabStop: string | undefined
  drag: Drag | undefined
  describedBy: string | undefined
  editing: CardEditing
  onOpenRules(columnId: string): void
}

export function ColumnView(props: Props) {
  const { column, cards, total, editing } = props
  const { actions } = editing
  const headingId = useId()
  const [renaming, setRenaming] = useState(false)
  const rules = column.rules.length
  const off = column.rules.filter((rule) => !rule.enabled).length
  const carried = props.drag?.keyboard ? 'lifted' : 'placeholder'
  const shown =
    total === undefined ? `${cards.length}` : t('column.countOf', { n: cards.length, total })
  return (
    // The whole column is where a card can be dropped: its header, below its cards, an empty one.
    <section
      className="column"
      role="listitem"
      aria-labelledby={headingId}
      data-column-id={column.id}
    >
      <header className="column-header">
        <h2 className="column-name" id={headingId} title={column.name} hidden={renaming}>
          {column.name}
        </h2>
        {renaming ? (
          <InlineEdit
            className="field column-name-field"
            initial={column.name}
            label={t('column.nameLabel')}
            limit={{ tooLong: 'limit.columnName', max: LIMITS.columnName }}
            onSubmit={(name) => actions.act({ type: 'column.rename', columnId: column.id, name })}
            onClose={(refocus) => {
              setRenaming(false)
              if (refocus) {
                focusSoon(() => menuButtonOf(column.id))
              }
            }}
            tell={actions.tell}
          />
        ) : (
          <>
            <span
              className="column-count"
              aria-label={
                total === undefined
                  ? tn(cards.length, 'column.cardsOne', 'column.cardsMany')
                  : t('column.shownOf', { n: cards.length, total })
              }
            >
              {shown}
            </span>
            {/* Out of the Tab order, as the column's menu has Rules… too. */}
            {rules > 0 ? (
              <button
                type="button"
                className={off === rules ? 'column-rules is-off' : 'column-rules'}
                tabIndex={-1}
                aria-label={`${tn(rules, 'rules.countOne', 'rules.countMany')}${off > 0 ? `, ${tn(off, 'rules.offOne', 'rules.offMany')}` : ''}`}
                aria-haspopup="dialog"
                aria-disabled={actions.readOnly ? 'true' : undefined}
                title={t('column.rulesOf', { name: column.name })}
                onClick={() => props.onOpenRules(column.id)}
              >
                <BoltIcon />
                {rules}
              </button>
            ) : null}
          </>
        )}
        <ColumnMenu
          column={column}
          index={props.index}
          count={props.count}
          actions={actions}
          onRename={() => setRenaming(true)}
          onOpenRules={props.onOpenRules}
        />
      </header>
      {cards.length === 0 ? (
        <p className="column-empty">{total ? t('column.noMatch') : t('column.noCards')}</p>
      ) : (
        <ul
          className="card-list"
          role="list"
          aria-label={t('column.cardsLabel', { name: column.name })}
        >
          {cards.map((card) => (
            <CardView
              key={card.id}
              card={card}
              chip={props.chipOf(card.id)}
              tabStop={card.id === props.tabStop}
              carried={card.id === props.drag?.cardId ? carried : undefined}
              describedBy={props.describedBy}
              editing={editing}
            />
          ))}
        </ul>
      )}
      <QuickAdd columnId={column.id} columnName={column.name} actions={actions} />
    </section>
  )
}
