import { NEWER_VERSION, NOT_LOADED, type BoardNotice } from './board-store'

// What the panel shows the person about how the board came to be.
export function describeNotice(notice: BoardNotice): string {
  switch (notice.kind) {
    case 'newer-version':
      return NEWER_VERSION
    case 'recovered':
      return notice.backupKey === undefined
        ? `The saved board was damaged (${notice.reason}) and there was no room to keep a copy. A new board was started.`
        : `The saved board was damaged (${notice.reason}). A copy is kept under "${notice.backupKey}" and a new board was started.`
    case 'runs-dropped':
      return `${notice.count === 1 ? 'A queued run was' : `${notice.count} queued runs were`} dropped because its card or column no longer exists.`
  }
}

export const UNVERIFIED_RUNS =
  'Orca did not give the full list of its workspaces, so runs that were running keep that state. Dismiss the ones that have ended.'

export { NOT_LOADED }
export const STOPPING = 'The plugin is shutting down.'
export const CARD_NOT_FOUND = 'Card not found.'
export const UNEXPECTED = 'The board hit an unexpected error. Try again.'
