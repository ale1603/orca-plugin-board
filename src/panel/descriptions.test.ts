import { afterEach, describe, expect, it } from 'vitest'
import { LIMITS } from '../shared/limits'
import type { BoardRequests } from '../shared/protocol'
import { descriptionSetRequest } from '../worker/request-input'
import { notSavedText, sendDescription } from './descriptions'
import { session } from './session'

type SetInput = BoardRequests['board.description.set']['input']
type SetOutput = BoardRequests['board.description.set']['output']

// A frame whose description saves answer `reply` (or reject with it) and are recorded, each one
// read as the worker reads it.
function frame(reply: (input: SetInput) => Promise<SetOutput>): SetInput[] {
  const sent: SetInput[] = []
  globalThis.orca = {
    plugin: {
      request: async (name, input) => {
        if (name !== 'board.description.set') {
          throw new Error(`unexpected ${name}`)
        }
        const save = descriptionSetRequest(input)
        sent.push(save)
        // Handed back untyped, as Orca hands over the worker's answer.
        return Reflect.get({ value: await reply(save) }, 'value')
      },
      on: () => ({ dispose: () => undefined })
    }
  }
  return sent
}

describe('sendDescription', () => {
  afterEach(() => {
    globalThis.orca = undefined
  })

  it('numbers every save of the page higher than the last, a retry of the same text too', async () => {
    const sent = frame(async () => ({ ok: true, applied: true }))
    await sendDescription('card-a', 'first')
    await sendDescription('card-b', 'other card')
    await sendDescription('card-a', 'first')
    expect(sent.map((save) => save.cardId)).toEqual(['card-a', 'card-b', 'card-a'])
    expect(sent.every((save) => save.session === session)).toBe(true)
    const numbers = sent.map((save) => save.seq)
    expect(numbers.every((n, index) => index === 0 || n > (numbers[index - 1] ?? n))).toBe(true)
  })

  it("counts a save the worker ignored as a newer one's: nothing is left to send", async () => {
    frame(async () => ({ ok: true, applied: false }))
    await expect(sendDescription('card-a', 'older')).resolves.toBeUndefined()
  })

  it("rejects with the worker's reason when it refuses the save", async () => {
    frame(async () => ({ ok: false, error: 'Card not found.' }))
    await expect(sendDescription('card-a', 'text')).rejects.toThrow('Card not found.')
  })

  it('rejects when the request fails on its way', async () => {
    frame(() => Promise.reject(Object.assign(new Error('late'), { code: 'timeout' })))
    await expect(sendDescription('card-a', 'text')).rejects.toMatchObject({ code: 'timeout' })
  })

  it('does not send a text over the limit, and says why', async () => {
    const sent = frame(async () => ({ ok: true, applied: true }))
    await expect(sendDescription('card-a', 'x'.repeat(LIMITS.description + 1))).rejects.toThrow(
      `The description is too long (at most ${LIMITS.description} characters).`
    )
    await sendDescription('card-a', 'x'.repeat(LIMITS.description))
    expect(sent).toHaveLength(1)
  })

  it('words a failure for the person', () => {
    expect(notSavedText(new Error('Card not found.'))).toBe(
      'The description was not saved. Card not found.'
    )
    expect(notSavedText({ code: 'timeout', message: 'late' })).toBe(
      'The description was not saved. The board did not answer in time.'
    )
  })
})
