import { useState, type ReactNode } from 'react'
import { t } from '../shared/i18n'
import { AlertIcon, CloseIcon, InfoIcon, LockIcon } from './icons'

type Shown = {
  readOnly: boolean
  notices: string[]
  error: string | undefined
}

type Props = Shown & {
  // A card is carried with the pointer: the banner stays as it is until the drop.
  hold: boolean
  onDismissError: () => void
  onDismissNotice: (notice: string) => void
}

function Notice(props: {
  tone: 'info' | 'error'
  icon: ReactNode
  children: ReactNode
  onDismiss?: () => void
}) {
  return (
    <div
      className={`notice notice-${props.tone}`}
      role={props.tone === 'error' ? 'alert' : 'status'}
    >
      <span className="notice-icon">{props.icon}</span>
      <div className="notice-text">{props.children}</div>
      {props.onDismiss ? (
        <button
          type="button"
          className="icon-button notice-dismiss"
          aria-label={props.tone === 'error' ? t('notice.dismissError') : t('notice.dismiss')}
          onClick={props.onDismiss}
        >
          <CloseIcon />
        </button>
      ) : null}
    </div>
  )
}

// What the worker wants the person to know, above the board. A read-only board explains itself
// and cannot be dismissed. A dismissed notice goes at once, and the worker is told so that later
// loads leave it out.
export function NoticeBanner({ hold, onDismissError, onDismissNotice, ...live }: Props) {
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(new Set())
  // A banner that came or went mid-drag would move the board under the pointer.
  const [held, setHeld] = useState<Shown>(live)
  const changed =
    held.readOnly !== live.readOnly || held.notices !== live.notices || held.error !== live.error
  if (!hold && changed) {
    setHeld(live)
  }
  const { readOnly, notices, error } = hold ? held : live
  const open = readOnly ? [] : notices.filter((notice) => !dismissed.has(notice))
  if (!readOnly && open.length === 0 && error === undefined) {
    return null
  }
  return (
    <section className="notices" aria-label={t('notice.label')}>
      {error === undefined ? null : (
        <Notice tone="error" icon={<AlertIcon />} onDismiss={onDismissError}>
          {error}
        </Notice>
      )}
      {readOnly ? (
        <Notice tone="info" icon={<LockIcon />}>
          <p className="notice-title">{t('notice.readOnly')}</p>
          {notices.map((notice) => (
            <p key={notice}>{notice}</p>
          ))}
        </Notice>
      ) : null}
      {open.map((notice) => (
        <Notice
          key={notice}
          tone="info"
          icon={<InfoIcon />}
          onDismiss={() => {
            setDismissed((before) => new Set(before).add(notice))
            onDismissNotice(notice)
          }}
        >
          {notice}
        </Notice>
      ))}
    </section>
  )
}
