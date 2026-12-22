import { useId, useState, type KeyboardEvent } from 'react'
import { t, tn } from '../shared/i18n'
import type { PickTargets } from '../shared/protocol'
import type { Column, Rule } from '../shared/types'
import { afterRemoval, focusSoon, type BoardActions } from './actions'
import { isPreviewId } from './drop-target'
import { PencilIcon, TrashIcon } from './icons'
import { targetText } from './rule-draft'

export const ADD_RULE = '[data-rules-add]'
export const editButtonOf = (ruleId: string): string => `[data-rule-edit="${CSS.escape(ruleId)}"]`
const deleteButtonOf = (ruleId: string): string => `[data-rule-delete="${CSS.escape(ruleId)}"]`

type Props = {
  column: Column
  actions: BoardActions
  lists: PickTargets | undefined
  onEdit(ruleId: string): void
}

// A column's rules, each with its on/off switch, edit and delete (asked in the row itself: a
// dialog cannot open over this one).
export function RuleList({ column, actions, lists, onEdit }: Props) {
  const [asking, setAsking] = useState<string>()
  if (column.rules.length === 0) {
    return <p className="rules-empty">{t('rules.none')}</p>
  }
  return (
    <ul className="rule-list">
      {column.rules.map((rule) => (
        <RuleRow
          key={rule.id}
          rule={rule}
          actions={actions}
          lists={lists}
          asking={asking === rule.id}
          onAsk={(ask) => {
            setAsking(ask ? rule.id : undefined)
            if (!ask) {
              focusSoon(() => document.querySelector(deleteButtonOf(rule.id)))
            }
          }}
          onDelete={() => {
            const next = afterRemoval(
              column.rules.map((entry) => entry.id),
              rule.id
            )
            setAsking(undefined)
            void actions.act({ type: 'rule.delete', ruleId: rule.id })
            focusSoon(() => document.querySelector(next ? editButtonOf(next) : ADD_RULE))
          }}
          onEdit={() => onEdit(rule.id)}
        />
      ))}
    </ul>
  )
}

function RuleRow(props: {
  rule: Rule
  actions: BoardActions
  lists: PickTargets | undefined
  asking: boolean
  onAsk(ask: boolean): void
  onDelete(): void
  onEdit(): void
}) {
  const { rule, actions } = props
  const summaryId = useId()
  // A rule only the preview has cannot be changed until the worker has it.
  const preview = isPreviewId(rule.id)
  const queued = actions.board.runs.filter(
    (run) => run.ruleId === rule.id && run.state === 'queued'
  ).length

  function onConfirmKey(event: KeyboardEvent<HTMLDivElement>): void {
    if (event.key === 'Escape') {
      // Cancels the question, not the whole dialog.
      event.preventDefault()
      event.stopPropagation()
      props.onAsk(false)
    }
  }

  return (
    <li className={rule.enabled ? 'rule-row' : 'rule-row is-off'}>
      <input
        type="checkbox"
        role="switch"
        className="switch"
        checked={rule.enabled}
        disabled={preview}
        aria-label={rule.name}
        aria-describedby={summaryId}
        title={rule.enabled ? t('rules.on') : t('rules.off')}
        onChange={(event) =>
          void actions.act({ type: 'rule.update', ruleId: rule.id, enabled: event.target.checked })
        }
      />
      <div className="rule-text">
        <p className="rule-name" dir="auto">
          {rule.name}
        </p>
        <p className="rule-summary" id={summaryId}>
          {rule.agent} · {targetText(rule.target, props.lists)}
        </p>
        <p className="rule-prompt" dir="auto">
          {rule.prompt}
        </p>
      </div>
      <div className="rule-buttons">
        <button
          type="button"
          className="icon-button"
          data-rule-edit={rule.id}
          aria-label={t('rules.editNamed', { name: rule.name })}
          disabled={preview}
          onClick={props.onEdit}
        >
          <PencilIcon />
        </button>
        <button
          type="button"
          className="icon-button is-danger"
          data-rule-delete={rule.id}
          aria-label={t('rules.deleteNamed', { name: rule.name })}
          disabled={preview}
          onClick={() => props.onAsk(true)}
        >
          <TrashIcon />
        </button>
      </div>
      {props.asking ? (
        <div
          className="rule-confirm"
          role="group"
          aria-label={t('rules.deleteAsk', { name: rule.name })}
          onKeyDown={onConfirmKey}
        >
          <p>
            {t('rules.deleteThis')}
            {queued > 0 ? ` ${tn(queued, 'rules.queuedOne', 'rules.queuedMany')}` : ''}
          </p>
          <button type="button" className="button" autoFocus onClick={() => props.onAsk(false)}>
            {t('common.cancel')}
          </button>
          <button type="button" className="button is-danger" onClick={props.onDelete}>
            {t('common.delete')}
          </button>
        </div>
      ) : null}
    </li>
  )
}
