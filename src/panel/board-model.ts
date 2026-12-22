import { t } from '../shared/i18n'
import type { CommandReply, LoadReply } from '../shared/protocol'
import type { BoardData } from '../shared/types'
import type { Message } from './ui/toast-state'

// What the panel knows about the board. `data` is the board as the worker last answered it;
// `preview` is what an optimistic change shows until every command sent has been answered.
export type BoardModel = {
  status: 'loading' | 'ready' | 'failed'
  data: BoardData | undefined
  // The worker life `data` comes from (see `LoadReply`).
  epoch: string | undefined
  preview: BoardData | undefined
  pending: number
  readOnly: boolean
  // The saved board is from a newer plugin: there is no board to show.
  newerVersion: boolean
  notices: string[]
  // A load that went wrong, until the person dismisses it (the board shown may be old).
  error: string | undefined
  // The newest word on a change: a refusal, a command lost in transit, or what the panel itself
  // has to say. Shown briefly; its id grows with each one.
  message: Message | undefined
}

export type BoardAction =
  | { type: 'loaded'; reply: LoadReply }
  | { type: 'load-failed'; error: string }
  | { type: 'retried' }
  | { type: 'sent'; preview?: BoardData }
  | { type: 'replied'; reply: CommandReply }
  | { type: 'send-failed'; error: string }
  | { type: 'error-dismissed' }
  | { type: 'told'; text: string }

export const initialModel: BoardModel = {
  status: 'loading',
  data: undefined,
  epoch: undefined,
  preview: undefined,
  pending: 0,
  readOnly: false,
  newerVersion: false,
  notices: [],
  error: undefined,
  message: undefined
}

// Replies can cross: a load answered before a command may arrive after it. Within one worker's
// life the revision only grows, so an older board never replaces a newer one.
const isNewer = (model: BoardModel, epoch: string, next: BoardData): boolean =>
  model.data !== undefined && epoch === model.epoch && next.revision >= model.data.revision

// A push asks for a load when the page holds nothing yet, a board from another worker life, or
// an older revision.
export const isBehind = (
  held: { epoch: string | undefined; revision: number | undefined },
  push: { epoch: string; revision: number }
): boolean =>
  held.revision === undefined || push.epoch !== held.epoch || push.revision > held.revision

const say = (model: BoardModel, text: string): Message => ({
  id: (model.message?.id ?? 0) + 1,
  text
})

export function reduceBoard(model: BoardModel, action: BoardAction): BoardModel {
  switch (action.type) {
    case 'loaded': {
      const { data, epoch, readOnly, newerVersion, notices } = action.reply
      // A first load's error goes once a board shows; a later one stays until dismissed.
      const error = model.data === undefined ? undefined : model.error
      // Loads come one at a time, so one from a worker that started since is its board as it is
      // (its revision may be lower: a board recovered from damage starts again).
      const taken = model.data === undefined || epoch !== model.epoch || isNewer(model, epoch, data)
      return taken
        ? { ...model, status: 'ready', data, epoch, readOnly, newerVersion, notices, error }
        : { ...model, status: 'ready' }
    }
    case 'load-failed':
      // A board already on screen stays; only the first load has nothing else to show.
      return model.data === undefined
        ? { ...model, status: 'failed', error: action.error }
        : { ...model, error: t('board.reloadFailed', { reason: action.error }) }
    case 'retried':
      return { ...model, status: 'loading', error: undefined }
    case 'sent':
      return { ...model, pending: model.pending + 1, preview: action.preview ?? model.preview }
    case 'replied': {
      const { reply } = action
      const pending = Math.max(0, model.pending - 1)
      // A reply from a worker that started since is not taken: the load that follows brings its
      // board (see useBoard).
      const data = isNewer(model, reply.epoch, reply.data) ? reply.data : model.data
      if (!reply.ok) {
        // The refused change leaves the screen; later ones show once the worker has them.
        return { ...model, pending, data, preview: undefined, message: say(model, reply.error) }
      }
      return { ...model, pending, data, preview: pending === 0 ? undefined : model.preview }
    }
    case 'send-failed':
      return {
        ...model,
        pending: Math.max(0, model.pending - 1),
        preview: undefined,
        message: say(model, action.error)
      }
    case 'error-dismissed':
      return { ...model, error: undefined }
    case 'told':
      return { ...model, message: say(model, action.text) }
  }
}

export const shownBoard = (model: BoardModel): BoardData | undefined => model.preview ?? model.data
