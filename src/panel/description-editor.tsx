import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode
} from 'react'
import { t } from '../shared/i18n'
import { LIMITS } from '../shared/limits'
import type { DescriptionSaver, DescriptionSavers, SaveStatus } from './description-saver'
import { renderMarkdown } from './markdown'
import { useDescription } from './use-description'

type Mode = 'write' | 'preview'

// The counter shows from here on, as the limit comes near.
const COUNT_FROM = LIMITS.description * 0.9

// What the polite status line says; typing alone says nothing.
const statusText = (status: SaveStatus): string =>
  status === 'saving' || status === 'saved' || status === 'failed' ? t(`desc.${status}`) : ''

type Props = { cardId: string; savers: DescriptionSavers; readOnly: boolean }

// A card's description: Markdown typed in a field, or shown rendered. Saved as it is typed. The
// parent keys it by card, so one card's text never shows in another's editor.
export function DescriptionEditor({ cardId, savers, readOnly }: Props) {
  const headingId = useId()
  const [saver] = useState(() => savers.open(cardId))
  // In an effect, not in `open`: a render may run twice, and only the editor that mounts is the
  // card's.
  useEffect(() => saver.claim(), [saver])
  const { load, retry } = useDescription(cardId, saver)
  const heading = (
    <h3 id={headingId} className="drawer-heading">
      {t('desc.heading')}
    </h3>
  )
  if (load.phase === 'ready') {
    return (
      <DescriptionPane
        saver={saver}
        initial={load.text}
        heading={heading}
        headingId={headingId}
        readOnly={readOnly}
      />
    )
  }
  return (
    <section className="drawer-section" aria-labelledby={headingId}>
      {heading}
      {load.phase === 'loading' ? (
        <p className="description-loading" role="status" aria-busy="true">
          {t('desc.loading')}
        </p>
      ) : (
        <div className="description-failed" role="alert">
          <p>{t('desc.loadFailed', { reason: load.message })}</p>
          <button type="button" className="button is-small" onClick={retry}>
            {t('common.tryAgain')}
          </button>
        </div>
      )}
    </section>
  )
}

function DescriptionPane(props: {
  saver: DescriptionSaver
  initial: string
  heading: ReactNode
  headingId: string
  readOnly: boolean
}) {
  const { saver, readOnly } = props
  const [text, setText] = useState(props.initial)
  // A card with notes opens on them rendered; an empty one opens ready to type.
  const [mode, setMode] = useState<Mode>(props.initial.trim() === '' ? 'write' : 'preview')
  const status = useSyncExternalStore(saver.subscribe, saver.status)
  const field = useRef<HTMLTextAreaElement>(null)
  const countId = useId()
  const focusField = useRef(false)
  // Drawn only in preview, and only again when the text changed.
  const html = useMemo(() => (mode === 'preview' ? renderMarkdown(text) : ''), [mode, text])

  // Closing the drawer or switching card: what was typed is sent, never dropped.
  useEffect(() => () => void saver.flush(), [saver])

  useEffect(() => {
    if (mode === 'write' && focusField.current) {
      focusField.current = false
      field.current?.focus()
      field.current?.setSelectionRange(text.length, text.length)
    }
  }, [mode, text.length])

  function show(next: Mode): void {
    if (next === mode) {
      return
    }
    void saver.flush()
    focusField.current = next === 'write'
    setMode(next)
  }

  const over = text.length > LIMITS.description
  return (
    <section className="drawer-section" aria-labelledby={props.headingId}>
      <div className="description-bar">
        {props.heading}
        <p className={`save-state is-${status}`} role="status">
          {statusText(status)}
        </p>
        {status === 'failed' ? (
          <button type="button" className="button is-small" onClick={() => void saver.retry()}>
            {t('common.retry')}
          </button>
        ) : null}
        <div className="segmented" role="group" aria-label={t('desc.view')}>
          {(['write', 'preview'] as const).map((each) => (
            <button
              key={each}
              type="button"
              className="segment"
              aria-pressed={mode === each}
              onClick={() => show(each)}
            >
              {each === 'write' ? t('desc.write') : t('desc.preview')}
            </button>
          ))}
        </div>
      </div>
      {mode === 'write' ? (
        <textarea
          ref={field}
          className="field description-field"
          value={text}
          readOnly={readOnly}
          aria-labelledby={props.headingId}
          aria-invalid={over || undefined}
          aria-describedby={text.length >= COUNT_FROM ? countId : undefined}
          placeholder={readOnly ? undefined : t('desc.placeholder')}
          onChange={(event) => {
            setText(event.target.value)
            saver.edit(event.target.value)
          }}
          onBlur={() => void saver.flush()}
        />
      ) : text.trim() === '' ? (
        <p className="markdown-empty">{t('desc.empty')}</p>
      ) : (
        <article
          className="markdown"
          tabIndex={0}
          aria-label={t('desc.previewLabel')}
          // Built by renderMarkdown: raw HTML is escaped; links and images are inert text.
          dangerouslySetInnerHTML={{ __html: html }}
        />
      )}
      {text.length >= COUNT_FROM ? (
        <p id={countId} className={over ? 'char-count is-over' : 'char-count'}>
          {text.length}/{LIMITS.description}
        </p>
      ) : null}
    </section>
  )
}
