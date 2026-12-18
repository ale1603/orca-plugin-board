import { refuse, Refusal } from '../shared/context'
import { entityId, isRecord, onlyKeys, record } from '../shared/fields'
import { MAX_INPUT_BYTES, type BoardRequests, type CommandRequest } from '../shared/protocol'

// What a panel request rejects with: Orca forwards `code` and `message` and nothing else, so the
// message must be one the person can read.
export class RequestError extends Error {
  readonly code: 'invalid_params' | 'action_failed'

  constructor(code: 'invalid_params' | 'action_failed', message: string) {
    super(message)
    this.code = code
  }
}

// Refuses a request that is too large before anything reads its shape.
export function checkSize(input: unknown): void {
  let json: string | undefined
  try {
    json = JSON.stringify(input)
  } catch {
    throw new RequestError('invalid_params', 'The request is not valid JSON.')
  }
  if (json !== undefined && Buffer.byteLength(json) > MAX_INPUT_BYTES) {
    throw new RequestError(
      'invalid_params',
      `The request is too large (at most ${MAX_INPUT_BYTES / 1024} KiB).`
    )
  }
}

// The shared validators refuse with a `Refusal`; the panel hears it as `invalid_params`.
function invalid<T>(read: () => T): T {
  try {
    return read()
  } catch (error) {
    throw error instanceof Refusal ? new RequestError('invalid_params', error.message) : error
  }
}

const wholeNumber = (value: unknown, what: string): number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
    ? value
    : refuse(`${what} must be a whole number, zero or more.`)

export const noInput = (raw: unknown): undefined =>
  raw === undefined || raw === null || (isRecord(raw) && Object.keys(raw).length === 0)
    ? undefined
    : invalid(() => refuse('This request takes no input.'))

// The command itself is parsed by `applyCommand`, which refuses it with a readable reason.
export const commandRequest = (raw: unknown): CommandRequest =>
  invalid(() => {
    const input = record(raw, 'The request')
    onlyKeys(input, ['command'])
    return { command: input.command }
  })

export const descriptionGetRequest = (
  raw: unknown
): BoardRequests['board.description.get']['input'] =>
  invalid(() => {
    const input = record(raw, 'The request')
    onlyKeys(input, ['cardId'])
    return { cardId: entityId(input.cardId, 'The card') }
  })

// The text is only compared with the notices the worker holds, never stored.
export const noticeDismissRequest = (
  raw: unknown
): BoardRequests['board.notices.dismiss']['input'] =>
  invalid(() => {
    const input = record(raw, 'The request')
    onlyKeys(input, ['notice'])
    return {
      notice: typeof input.notice === 'string' ? input.notice : refuse('The notice must be text.')
    }
  })

// The text may be any length here: the store refuses one over the cap with its own message.
export const descriptionSetRequest = (
  raw: unknown
): BoardRequests['board.description.set']['input'] =>
  invalid(() => {
    const input = record(raw, 'The request')
    onlyKeys(input, ['cardId', 'text', 'session', 'seq'])
    return {
      cardId: entityId(input.cardId, 'The card'),
      text: typeof input.text === 'string' ? input.text : refuse('The description must be text.'),
      session: entityId(input.session, 'The session'),
      seq: wholeNumber(input.seq, 'The save number')
    }
  })
