import { useId, type RefObject } from 'react'
import type { BoardCommand } from '../shared/commands'
import { focusSoon, type BoardActions } from './actions'
import { historyOf, RUN_HELP, RUN_LABEL, type HistoryRow } from './run-view'

// English month names, as the rest of the panel is in English.
const WHEN = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short' })

// After a retry or a dismiss the button pressed goes: the focus moves to the next button of that
// run, else of a later run, else of an earlier one, else to `root` itself.
function focusAfter(root: HTMLElement | null, runId: string): void {
  focusSoon(() => {
    const rows = [...(root?.querySelectorAll<HTMLElement>('.run-row') ?? [])]
    const at = rows.findIndex((row) => row.dataset.runId === runId)
    const order = [...rows.slice(Math.max(at, 0)), ...rows.slice(0, Math.max(at, 0)).reverse()]
    const next = order.map((row) => row.querySelector('button')).find((button) => button)
    return next ?? root
  })
}

// A card's runs, newest first: what each did, with retry and dismiss (none on a read-only board).
// A run that changes while it is shown is read out once, by the panel's run news (app.tsx).
// `root` holds the list and takes the focus when no button is left to take it.
export function RunHistory({
  cardId,
  actions,
  root
}: {
  cardId: string
  actions: BoardActions
  root: RefObject<HTMLElement | null>
}) {
  const rows = historyOf(actions.board, cardId)
  if (rows.length === 0) {
    return <p className="runs-empty">No runs yet.</p>
  }
  const act = (row: HistoryRow, command: BoardCommand): void => {
    void actions.act(command)
    focusAfter(root.current, row.run.id)
  }
  return (
    <ul className="run-list" aria-label="Runs">
      {rows.map((row) => (
        <RunRow key={row.run.id} row={row} actions={actions} act={act} />
      ))}
    </ul>
  )
}

function RunRow(props: {
  row: HistoryRow
  actions: BoardActions
  act(row: HistoryRow, command: BoardCommand): void
}) {
  const { row, actions, act } = props
  const { run, retry, dismiss } = row
  const headId = useId()
  const dismissId = useId()
  return (
    <li className="run-row" data-run-id={run.id}>
      <span className={`run-dot run-${run.state}`} aria-hidden="true" />
      <div className="run-text">
        <p id={headId} className="run-head">
          <span className="run-rule" dir="auto">
            {row.rule}
          </span>{' '}
          <span className={`run-state is-${run.state}`}>{RUN_LABEL[run.state]}</span>
        </p>
        <p className="run-note" dir="auto">
          {run.message ?? RUN_HELP[run.state]}
        </p>
        <p className="run-when">
          {row.column}
          {run.attempt > 0 ? ` · retry ${run.attempt}` : ''} ·{' '}
          <time dateTime={new Date(run.updatedAt).toISOString()}>{WHEN.format(run.updatedAt)}</time>
        </p>
      </div>
      {!actions.readOnly && (retry || dismiss) ? (
        <div className="run-buttons">
          {retry ? (
            <button
              type="button"
              className="button is-small"
              aria-describedby={headId}
              aria-disabled={retry.off ? 'true' : undefined}
              title={retry.off}
              onClick={() =>
                retry.off ? actions.tell(retry.off) : act(row, { type: 'run.retry', runId: run.id })
              }
            >
              Retry
            </button>
          ) : null}
          {dismiss ? (
            <button
              type="button"
              className="button is-small"
              aria-describedby={`${headId} ${dismissId}`}
              title={dismiss}
              onClick={() => act(row, { type: 'run.dismiss', runId: run.id })}
            >
              Dismiss
            </button>
          ) : null}
          <span id={dismissId} hidden>
            {dismiss}
          </span>
        </div>
      ) : null}
    </li>
  )
}
