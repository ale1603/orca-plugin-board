import { useId } from 'react'
import { t } from '../shared/i18n'
import { LIMITS } from '../shared/limits'
import type { Card } from '../shared/types'
import type { CardEditing } from './card-editing'
import { isPreviewId } from './drop-target'
import { MoreIcon, PencilIcon, TrashIcon } from './icons'
import { InlineEdit } from './inline-edit'
import { runLabel, type RunChip } from './run-view'
import { Menu } from './ui/menu'

// A card's title and, below it, the chip of where its runs stand (the rule by rule explanation is
// its tooltip, and the card's description). Shared by the card and the drag overlay.
export function CardBody({ card, chip }: { card: Card; chip: RunChip }) {
  return (
    <>
      {/* `auto`: a right-to-left title reads and aligns from the right. */}
      <p className="card-title" dir="auto">
        {card.title}
      </p>
      {card.link ? (
        <p className="card-link" dir="auto" title={card.link.url}>
          {card.link.ref}
        </p>
      ) : null}
      {chip.state === 'none' ? null : (
        <p className="card-meta" title={chip.text}>
          <span className={`run-chip is-${chip.state}`}>
            <span className={`run-dot run-${chip.state}`} aria-hidden="true" />
            {runLabel(chip.state)}
          </span>
        </p>
      )}
    </>
  )
}

type Props = {
  card: Card
  chip: RunChip
  // The column's one Tab stop; the arrow keys reach the others.
  tabStop: boolean
  // Carried by the pointer (its slot, the card itself follows the pointer) or by the keyboard.
  carried: 'placeholder' | 'lifted' | undefined
  // The keyboard instructions, when cards can be moved.
  describedBy: string | undefined
  editing: CardEditing
}

export function CardView({ card, chip, tabStop, carried, describedBy, editing }: Props) {
  const { actions } = editing
  const renaming = editing.renaming === card.id
  const chipId = useId()
  const described = [chip.state === 'none' ? undefined : chipId, describedBy].filter(Boolean)
  return (
    <li
      className={carried ? `card is-${carried}` : 'card'}
      tabIndex={tabStop ? 0 : -1}
      data-card-id={card.id}
      aria-roledescription={describedBy ? t('card.draggable') : undefined}
      aria-describedby={described.length > 0 ? described.join(' ') : undefined}
    >
      {renaming ? (
        <InlineEdit
          multiline
          className="field card-title-field"
          initial={card.title}
          label={t('card.titleLabel')}
          limit={{ tooLong: 'limit.cardTitle', max: LIMITS.title }}
          onSubmit={(title) => actions.act({ type: 'card.rename', cardId: card.id, title })}
          onClose={(refocus) => editing.renamed(card.id, refocus)}
          tell={actions.tell}
        />
      ) : (
        <CardBody card={card} chip={chip} />
      )}
      <span id={chipId} hidden>
        {chip.text}
      </span>
      {/* Off the Tab order (the card is one stop): F2, Delete and Shift+F10 reach it too. */}
      {renaming || actions.readOnly || isPreviewId(card.id) ? null : (
        <Menu
          label={t('menu.cardActions', { title: card.title })}
          className="icon-button card-menu"
          tabIndex={-1}
          items={[
            {
              label: t('menu.rename'),
              icon: <PencilIcon />,
              onSelect: () => editing.rename(card.id)
            },
            'separator',
            {
              label: t('menu.deleteCard'),
              icon: <TrashIcon />,
              danger: true,
              onSelect: () => editing.askDelete(card.id)
            }
          ]}
        >
          <MoreIcon />
        </Menu>
      )}
    </li>
  )
}
