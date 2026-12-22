import { t } from '../shared/i18n'
import { AlertIcon, LockIcon } from './icons'

const SKELETON_COLUMNS = [3, 2, 1]

// Shown only until the first board arrives. It fades in late, so a quick load never flashes it.
export function LoadingState() {
  return (
    <main className="board loading" aria-label={t('board.label')} aria-busy="true">
      <p className="visually-hidden" role="status">
        {t('state.loading')}
      </p>
      <div className="board-columns" aria-hidden="true">
        {SKELETON_COLUMNS.map((cards, column) => (
          <div className="column skeleton-column" key={column}>
            <div className="skeleton-header">
              <span className="skeleton-bar" />
            </div>
            <div className="card-list">
              {Array.from({ length: cards }, (_, card) => (
                <span className="skeleton-card" key={card} />
              ))}
            </div>
          </div>
        ))}
      </div>
    </main>
  )
}

// The first load failed, so there is no board to show. Loading again is safe to repeat.
export function ErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <main className="board-error" aria-label={t('board.label')}>
      <div className="board-error-body" role="alert">
        <span className="board-error-icon">
          <AlertIcon />
        </span>
        <h1 className="board-error-title">{t('state.loadFailed')}</h1>
        <p className="board-error-message">{message}</p>
      </div>
      <button type="button" className="button" onClick={onRetry}>
        {t('common.tryAgain')}
      </button>
    </main>
  )
}

// The saved board is from a newer plugin. Nothing of it is shown (an empty board would look like
// lost cards) and nothing can be changed; the worker's notice says what to do.
export function NewerVersionState({ notices }: { notices: string[] }) {
  return (
    <main className="board-error" aria-label={t('board.label')}>
      <div className="board-error-body" role="status">
        <span className="board-error-icon is-info">
          <LockIcon />
        </span>
        <h1 className="board-error-title">{t('state.newerVersion')}</h1>
        {notices.map((notice) => (
          <p className="board-error-message" key={notice}>
            {notice}
          </p>
        ))}
      </div>
    </main>
  )
}
