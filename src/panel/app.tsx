import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type RefObject
} from 'react'
import type { BoardCommand } from '../shared/commands'
import type { BoardData, Card } from '../shared/types'
import { cardSelector, columnSelector, focusSoon, type BoardActions } from './actions'
import { BoardView } from './board-view'
import { CardDrawer } from './card-drawer'
import { createDescriptionSavers } from './description-saver'
import { notSavedText, sendDescription } from './descriptions'
import { ImportDialog } from './import-dialog'
import { isPreviewId, previewOf } from './drop-target'
import { NoticeBanner } from './notice-banner'
import { ErrorState, LoadingState, NewerVersionState } from './panel-states'
import { runNews } from './run-view'
import { matchText, searchWords, shownColumns } from './search'
import { SearchBar, useSearchQuery } from './search-bar'
import { Toast } from './ui/toast'
import { useBoard } from './use-board'
import { useShortcuts } from './use-shortcuts'

// What the runs did since the last board, for a polite live region: started, needs you, ended.
// Each piece of news has its own id, so the same words twice (a retry that failed again) are
// read twice.
function useRunNews(board: BoardData | undefined): { id: number; text: string } {
  const [news, setNews] = useState({ id: 0, text: '' })
  const last = useRef(board)
  useEffect(() => {
    const before = last.current
    last.current = board
    const text = before && board ? runNews(before, board) : ''
    if (text) {
      setNews((now) => ({ id: now.id + 1, text }))
    }
  }, [board])
  return news
}

// Once the drawer has closed and taken the focus with it (Escape, Close, or its card deleted here
// or elsewhere), the focus goes back to the card; else (a search hides it now, or it is gone) to
// its column's Tab stop; else to the search field. Never to the page itself.
function useFocusBack(opened: Card | undefined, search: RefObject<HTMLElement | null>): void {
  const last = useRef(opened)
  useLayoutEffect(() => {
    const closed = last.current
    last.current = opened
    if (closed && !opened && document.activeElement === document.body) {
      const column = columnSelector(closed.columnId)
      focusSoon(
        () =>
          document.querySelector(cardSelector(closed.id)) ??
          document.querySelector(`${column} [tabindex="0"], ${column} [data-quick-add]`) ??
          search.current
      )
    }
  })
}

// The drawer is at most 440px wide (drawer.css): in a sidebar that narrow it covers the whole board.
const DRAWER_COVERS = '(max-width: 440px)'

function useDrawerCovers(): boolean {
  return useSyncExternalStore(
    (changed) => {
      const query = window.matchMedia(DRAWER_COVERS)
      query.addEventListener('change', changed)
      return () => query.removeEventListener('change', changed)
    },
    () => window.matchMedia(DRAWER_COVERS).matches
  )
}

export function App() {
  const { model, board, send, tell, retry, dismissError, dismissNotice } = useBoard()
  const [dragging, setDragging] = useState(false)
  const [importing, setImporting] = useState(false)
  const [query, setQuery] = useSearchQuery()
  const search = useRef<HTMLInputElement>(null)
  useShortcuts(search)
  const shown = useMemo(() => (board ? shownColumns(board, query) : []), [board, query])
  const news = useRunNews(board)
  // The card whose drawer is open: a new object on every open (see CardDrawer's `opening`).
  const [open, setOpen] = useState<{ cardId: string }>()
  // For the page's life: text typed in a drawer since closed still has to reach the worker.
  const [savers] = useState(() =>
    createDescriptionSavers({
      write: sendDescription,
      onError: (_cardId, error) => tell(notSavedText(error))
    })
  )
  const opened = board?.cards.find((card) => card.id === open?.cardId)
  if (open && board && !opened) {
    // The card was deleted: its drawer stays closed, even if the card came back.
    setOpen(undefined)
  }
  useFocusBack(open ? opened : undefined, search)
  const covers = useDrawerCovers()

  // Best effort only: Orca may close the page without notice, and what a closing page sends may
  // never reach the worker, so text is saved as it is typed (description-saver.ts).
  useEffect(() => {
    const leave = (): void => void savers.leave()
    window.addEventListener('pagehide', leave)
    return () => window.removeEventListener('pagehide', leave)
  }, [savers])

  if (model.status === 'loading') {
    return <LoadingState />
  }
  if (model.newerVersion) {
    return <NewerVersionState notices={model.notices} />
  }
  if (board === undefined) {
    return <ErrorState message={model.error ?? 'Try again.'} onRetry={retry} />
  }
  const filtering = searchWords(query).length > 0
  const result = filtering ? matchText(shown) : undefined
  const actions: BoardActions = {
    board,
    readOnly: model.readOnly,
    // The change shows at once, computed as the worker will; the worker's answer replaces it.
    async act(command: BoardCommand) {
      const taken = await send(command, previewOf(board, command))
      if (taken && command.type === 'card.delete') {
        // Its description went with it: what was typed is not sent to a card that is gone. Not
        // before: a refused delete keeps the card, and the text.
        savers.discard(command.cardId)
      }
      return taken
    },
    tell,
    message: model.message
  }
  return (
    <div className="app">
      <NoticeBanner
        readOnly={model.readOnly}
        notices={model.notices}
        error={model.error}
        hold={dragging}
        onDismissError={dismissError}
        onDismissNotice={dismissNotice}
      />
      <SearchBar
        query={query}
        onQuery={setQuery}
        inputRef={search}
        result={result}
        nothing={filtering && shown.every((column) => column.cardIds.length === 0)}
        onImport={model.readOnly ? undefined : () => setImporting(true)}
      />
      <div className="board-area">
        <BoardView
          board={board}
          shown={shown}
          filtering={filtering}
          lock={model.readOnly ? 'read-only' : model.pending > 0 ? 'busy' : undefined}
          send={send}
          onOpen={(cardId) => isPreviewId(cardId) || setOpen({ cardId })}
          // Under a drawer that covers it all, the board is out of reach for a screen reader too.
          // A narrower drawer leaves it usable: a click on another card shows that one.
          inert={open !== undefined && opened !== undefined && covers}
          actions={actions}
          onDragging={setDragging}
        />
        {open && opened ? (
          <CardDrawer
            card={opened}
            opening={open}
            actions={actions}
            savers={savers}
            onClose={() => setOpen(undefined)}
          />
        ) : null}
      </div>
      {importing ? <ImportDialog actions={actions} onClose={() => setImporting(false)} /> : null}
      <Toast message={model.message} />
      <p className="visually-hidden" aria-live="polite" aria-atomic="true">
        <span key={news.id}>{news.text}</span>
      </p>
    </div>
  )
}
