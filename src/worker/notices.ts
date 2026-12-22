import { t, tn } from '../shared/i18n'
import { newerVersion, notLoaded, type BoardNotice } from './board-store'

// What the panel shows the person about how the board came to be.
export function describeNotice(notice: BoardNotice): string {
  switch (notice.kind) {
    case 'newer-version':
      return newerVersion()
    case 'recovered':
      return notice.backupKey === undefined
        ? t('notice.recoveredNoCopy', { reason: notice.reason })
        : t('notice.recovered', { reason: notice.reason, key: notice.backupKey })
    case 'runs-dropped':
      return tn(notice.count, 'notice.runsDroppedOne', 'notice.runsDroppedMany')
  }
}

export const unverifiedRuns = (): string => t('notice.unverifiedRuns')

export { notLoaded }
export const stopping = (): string => t('notice.stopping')
export const cardNotFound = (): string => t('refuse.cardNotFound')
export const unexpected = (): string => t('notice.unexpected')
