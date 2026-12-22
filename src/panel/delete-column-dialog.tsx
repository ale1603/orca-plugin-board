import { useId, useState } from 'react'
import { t, tn } from '../shared/i18n'
import { afterRemoval, columnSelector, focusSoon, type BoardActions } from './actions'
import {
  deleteColumnCommand,
  deleteColumnPlan,
  droppedRuns,
  runsQueuedByMove,
  type CardsChoice
} from './delete-column'
import { Dialog } from './ui/dialog'

// Asks before a column goes, and what becomes of its cards: moved to another column (the one
// before it by default) or deleted with it. Says what else goes: its rules and their queued runs.
export function DeleteColumnDialog({
  columnId,
  actions,
  onClose
}: {
  columnId: string
  actions: BoardActions
  onClose(): void
}) {
  const { board } = actions
  const plan = deleteColumnPlan(board, columnId)
  const [keep, setKeep] = useState(true)
  const [picked, setPicked] = useState(plan?.defaultTarget ?? '')
  const name = useId()
  if (!plan) {
    return null
  }
  const { column, cards, targets } = plan
  // The column picked may have been deleted meanwhile.
  const to = targets.some((target) => target.id === picked) ? picked : plan.defaultTarget
  const choice: CardsChoice =
    cards > 0 && keep && to !== undefined ? { cards: 'move', to } : { cards: 'delete' }
  const dropped = droppedRuns(board, columnId, choice)
  const queued = choice.cards === 'move' ? runsQueuedByMove(board, columnId, choice.to) : 0
  const toName = targets.find((target) => target.id === to)?.name ?? ''
  const rules = column.rules.length

  function confirm(): void {
    const next = afterRemoval(
      board.columns.map((entry) => entry.id),
      columnId
    )
    void actions.act(deleteColumnCommand(columnId, choice))
    onClose()
    focusSoon(() => (next ? document.querySelector(`${columnSelector(next)} .column-menu`) : null))
  }

  return (
    <Dialog
      title={t('delColumn.title', { name: column.name })}
      description={
        cards === 0 ? t('delColumn.empty') : tn(cards, 'delColumn.holdsOne', 'delColumn.holdsMany')
      }
      onClose={onClose}
      actions={
        <>
          <button
            type="button"
            className="button"
            data-autofocus={cards === 0 ? '' : undefined}
            onClick={onClose}
          >
            {t('common.cancel')}
          </button>
          <button type="button" className="button is-danger" onClick={confirm}>
            {t('delColumn.confirm')}
          </button>
        </>
      }
    >
      {cards > 0 ? (
        <fieldset className="choices">
          <legend className="visually-hidden">{t('delColumn.choice')}</legend>
          <label className="choice">
            <input
              type="radio"
              name={name}
              checked={keep}
              data-autofocus={keep ? '' : undefined}
              onChange={() => setKeep(true)}
            />
            <span>{tn(cards, 'delColumn.moveOne', 'delColumn.moveMany')}</span>
          </label>
          <select
            className="field choice-select"
            aria-label={t('delColumn.target')}
            value={to}
            disabled={!keep}
            onChange={(event) => setPicked(event.target.value)}
          >
            {targets.map((target) => (
              <option key={target.id} value={target.id}>
                {target.name}
              </option>
            ))}
          </select>
          <label className="choice">
            <input
              type="radio"
              name={name}
              checked={!keep}
              data-autofocus={keep ? undefined : ''}
              onChange={() => setKeep(false)}
            />
            <span>{tn(cards, 'delColumn.deleteOne', 'delColumn.deleteMany')}</span>
          </label>
        </fieldset>
      ) : null}
      {rules > 0 || dropped > 0 || queued > 0 ? (
        <ul className="dialog-notes">
          {rules > 0 ? <li>{tn(rules, 'delColumn.rulesOne', 'delColumn.rulesMany')}</li> : null}
          {dropped > 0 ? (
            <li>{tn(dropped, 'delColumn.droppedOne', 'delColumn.droppedMany')}</li>
          ) : null}
          {queued > 0 ? (
            <li>{tn(queued, 'delColumn.queuesOne', 'delColumn.queuesMany', { to: toName })}</li>
          ) : null}
        </ul>
      ) : null}
    </Dialog>
  )
}
