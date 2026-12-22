import { useEffect, useId, useState } from 'react'
import type { GitlabHit } from '../shared/gitlab'
import { t, tn } from '../shared/i18n'
import type { BoardActions } from './actions'
import { errorText, request } from './orca-bridge'
import { Dialog } from './ui/dialog'

type Found = { items: GitlabHit[]; truncated: boolean }

// What the toast says once the cards are in.
export function importedText(done: { added: number; skipped: number; notice: string | null }) {
  const added = tn(done.added, 'import.addedOne', 'import.addedMany')
  const skipped = done.skipped > 0 ? ` ${t('import.skipped', { n: done.skipped })}` : ''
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
      title={t('import.title')}
      description={t('import.description')}
      onClose={onClose}
      actions={
        <>
          <button type="button" className="button" onClick={onClose}>
            {t('common.close')}
          </button>
          <button
            key="import"
            type="button"
            className="button is-primary"
            aria-disabled={picked.size === 0 || busy !== undefined ? 'true' : undefined}
            onClick={() => picked.size > 0 && busy === undefined && void add()}
          >
            {picked.size > 0 ? t('import.importN', { n: picked.size }) : t('import.import')}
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
            {t('import.host')}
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
            {t('import.query')}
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
          <span>{t('import.mine')}</span>
        </label>
        <div>
          <button type="submit" className="button" aria-disabled={busy ? 'true' : undefined}>
            {busy === 'search' ? t('import.searching') : t('import.search')}
          </button>
        </div>
      </form>
      <p className="form-problem" role="alert">
        {problem}
      </p>
      {found ? (
        <div className="import-results">
          {found.items.length === 0 ? (
            <p className="form-hint">{t('import.none')}</p>
          ) : (
            <ul className="import-list" aria-label={t('import.found')}>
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
                          {[
                            item.ref,
                            ...item.labels,
                            ...(already ? [t('import.onBoard')] : [])
                          ].join(' · ')}
                        </span>
                      </span>
                    </label>
                  </li>
                )
              })}
            </ul>
          )}
          {found.truncated ? <p className="form-hint">{t('import.truncated')}</p> : null}
          <div className="form-field">
            <label className="form-label" htmlFor={`${formId}-column`}>
              {t('import.column')}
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
