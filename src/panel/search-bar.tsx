import { useCallback, useState, type RefObject } from 'react'
import { t } from '../shared/i18n'
import { CloseIcon, SearchIcon } from './icons'

const KEY = 'board.search'

// The search lasts as long as the page does: a reload of the same page keeps it, through the
// frame's session storage when it has one.
export function useSearchQuery(): [string, (query: string) => void] {
  const [query, setQuery] = useState(() => {
    try {
      return sessionStorage.getItem(KEY) ?? ''
    } catch {
      return ''
    }
  })
  const set = useCallback((next: string) => {
    setQuery(next)
    try {
      if (next) {
        sessionStorage.setItem(KEY, next)
      } else {
        sessionStorage.removeItem(KEY)
      }
    } catch {
      // No session storage in this frame: the search lasts until the page closes.
    }
  }, [])
  return [query, set]
}

type Props = {
  query: string
  onQuery(query: string): void
  inputRef: RefObject<HTMLInputElement | null>
  // What a search found ("3 cards match."), while searching.
  result: string | undefined
  nothing: boolean
  // Opens the GitLab import; left out when the board cannot change.
  onImport?: () => void
}

// Filters the cards by title. Ctrl+F (Cmd+F) comes here; Escape clears it and keeps the focus.
export function SearchBar({ query, onQuery, inputRef, result, nothing, onImport }: Props) {
  return (
    <div className="toolbar" role="search">
      <div className="toolbar-row">
        <div className="search">
          <SearchIcon />
          <input
            ref={inputRef}
            type="search"
            className="search-field"
            value={query}
            placeholder={t('search.placeholder')}
            aria-label={t('search.placeholder')}
            aria-keyshortcuts="Control+F Meta+F"
            spellCheck={false}
            onChange={(event) => onQuery(event.target.value)}
            onKeyDown={(event) => {
              // Not while composing text: Escape then cancels the composition.
              if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
                event.preventDefault()
                onQuery('')
              }
            }}
          />
          {query ? (
            <button
              type="button"
              className="icon-button search-clear"
              aria-label={t('search.clear')}
              onClick={() => {
                onQuery('')
                inputRef.current?.focus()
              }}
            >
              <CloseIcon />
            </button>
          ) : null}
        </div>
        {onImport ? (
          <button
            type="button"
            className="button is-small"
            aria-label={t('search.import')}
            onClick={onImport}
          >
            {t('search.import')}
          </button>
        ) : null}
      </div>
      {nothing ? (
        <p className="search-nothing" dir="auto">
          {t('search.nothing')} <span className="search-term">“{query.trim()}”</span>.
        </p>
      ) : null}
      <p className="visually-hidden" aria-live="polite" aria-atomic="true">
        {result}
      </p>
    </div>
  )
}
