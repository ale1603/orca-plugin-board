import { t } from '../shared/i18n'
import { LIMITS } from '../shared/limits'
import { errorText, request } from './orca-bridge'
import { session } from './session'
import { tooLongText } from './text-entry'

// Every save this page sends gets a higher number, a retry too: a save that timed out here may
// still reach the worker later, and its lower number makes the worker ignore it.
let seq = 0

// Sends one card's description. Rejects with the reason it was not stored.
export async function sendDescription(cardId: string, text: string): Promise<void> {
  if (text.length > LIMITS.description) {
    // The worker refuses it too, and over the request size limit with a less useful reason.
    throw new Error(tooLongText('limit.description', LIMITS.description))
  }
  seq += 1
  const reply = await request('board.description.set', { cardId, text, session, seq })
  // `applied: false` means a newer save of this page got there first: nothing is lost.
  if (!reply.ok) {
    throw new Error(reply.error)
  }
}

export const notSavedText = (error: unknown): string =>
  t('desc.notSaved', { reason: errorText(error) })
