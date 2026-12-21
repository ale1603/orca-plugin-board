import { useEffect, useId, useState } from 'react'
import type { GitlabHit } from '../shared/gitlab'
import type { BoardActions } from './actions'
import { errorText, request } from './orca-bridge'
import { Dialog } from './ui/dialog'

type Found = { items: GitlabHit[]; truncated: boolean }

// What the toast says once the cards are in.
export function importedText(done: { added: number; skipped: number; notice: string | null }) {
  const added = `Added ${done.added} ${done.added === 1 ? 'card' : 'cards'}.`
  const skipped = done.skipped > 0 ? ` ${done.skipped} already on the board.` : ''
  return `${added}${skipped}${done.notice ? ` ${done.notice}` : ''}`
}

// Finds open GitLab issues through the GitLab CLI and adds the ones picked as cards at the foot of
// a column. The cards start none of the column's rules: moving a card does.
export function ImportDialog({ actions, onClose }: { actions: BoardActions; onClose(): void }) {
  const formId = useId()
  const [host, setHost] = useState('')
  const [query, setQuery] = useState('')
  const [mine, setMine] = useState(true)
  const [found, setFound] = useState<Found>()
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set())
  const [columnId, setColumnId] = useState(actions.board.columns[0]?.id ?? '')
  const [busy, setBusy] = useState<'search' | 'import'>()
  const [problem, setProblem] = useState<string>()
  const onBoard = new Set(actions.board.cards.flatMap((card) => (card.link ? [card.link.url] : [])))

  // The host of the last search that worked, unless the person has typed one already.
  useEffect(() => {
    let open = true
    request('board.gitlab.settings', undefined).then(
      (saved) => open && setHost((typed) => typed || saved.host),
      () => undefined
    )
    return () => {
      open = false
    }
  }, [])

  async function search(): Promise<void> {
    setBusy('search')
    setProblem(undefined)
    try {
      setFound(await request('board.gitlab.search', { host, query, mine }))
      setPicked(new Set())
    } catch (error) {
      setProblem(errorText(error))
    } finally {
      setBusy(undefined)
    }
  }

  async function add(): Promise<void> {
    setBusy('import')
    setProblem(undefined)
    try {
      const done = await request('board.gitlab.import', { columnId, urls: [...picked] })
      actions.tell(importedText(done))
      onClose()
    } catch (error) {
      setProblem(errorText(error))
      setBusy(undefined)
    }
  }

  function toggle(url: string, on: boolean): void {
    setPicked((now) => new Set([...now].filter((each) => each !== url).concat(on ? [url] : [])))
  }

  return (
    <Dialog
      title="Import GitLab issues"
      description="Finds open issues with the GitLab CLI (glab). The cards you pick are added at the foot of a column and start none of its rules: move a card to start them."
      onClose={onClose}
      actions={
        <>
          <button type="button" className="button" onClick={onClose}>
            Close
          </button>
          <button
            key="import"
            type="button"
            className="button is-primary"
            aria-disabled={picked.size === 0 || busy !== undefined ? 'true' : undefined}
            onClick={() => picked.size > 0 && busy === undefined && void add()}
          >
            {picked.size > 0 ? `Import ${picked.size}` : 'Import'}
          </button>
        </>
      }
    >
      <form
        id={formId}
        className="form-fields"
        noValidate
        aria-busy={busy === 'search' || undefined}
        onSubmit={(event) => {
          event.preventDefault()
          if (busy === undefined) {
            void search()
          }
        }}
      >
        <div className="form-field">
          <label className="form-label" htmlFor={`${formId}-host`}>
            GitLab host (optional)
          </label>
          <input
            id={`${formId}-host`}
            className="field"
            value={host}
            placeholder="gitlab.example.com"
            spellCheck={false}
            autoComplete="off"
            onChange={(event) => setHost(event.target.value)}
          />
        </div>
        <div className="form-field">
          <label className="form-label" htmlFor={`${formId}-query`}>
            Search, or paste an issue address
          </label>
          <input
            id={`${formId}-query`}
            className="field"
            value={query}
            data-autofocus=""
            spellCheck={false}
            autoComplete="off"
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
        <label className="choice">
          <input
            type="checkbox"
            checked={mine}
            onChange={(event) => setMine(event.target.checked)}
          />
          <span>Only issues assigned to me</span>
        </label>
        <div>
          <button type="submit" className="button" aria-disabled={busy ? 'true' : undefined}>
            {busy === 'search' ? 'Searching…' : 'Search'}
          </button>
        </div>
      </form>
      <p className="form-problem" role="alert">
        {problem}
      </p>
      {found ? (
        <div className="import-results">
          {found.items.length === 0 ? (
            <p className="form-hint">No open issues found.</p>
          ) : (
            <ul className="import-list" aria-label="Issues found">
              {found.items.map((item) => {
                const already = onBoard.has(item.url)
                return (
                  <li key={item.url} className="import-row">
                    <label className="choice">
                      <input
                        type="checkbox"
                        checked={already || picked.has(item.url)}
                        disabled={already}
                        onChange={(event) => toggle(item.url, event.target.checked)}
                      />
                      <span className="import-text">
                        <span className="import-title" dir="auto">
                          {item.title}
                        </span>
                        <span className="import-meta" dir="auto">
                          {[item.ref, ...item.labels, ...(already ? ['On the board'] : [])].join(
                            ' · '
                          )}
                        </span>
                      </span>
                    </label>
                  </li>
                )
              })}
            </ul>
          )}
          {found.truncated ? (
            <p className="form-hint">
              Only the first 20 are shown. Narrow the search to see others.
            </p>
          ) : null}
          <div className="form-field">
            <label className="form-label" htmlFor={`${formId}-column`}>
              Add to column
            </label>
            <select
              id={`${formId}-column`}
              className="field"
              value={columnId}
              onChange={(event) => setColumnId(event.target.value)}
            >
              {actions.board.columns.map((column) => (
                <option key={column.id} value={column.id}>
                  {column.name}
                </option>
              ))}
            </select>
          </div>
        </div>
      ) : null}
    </Dialog>
  )
}
