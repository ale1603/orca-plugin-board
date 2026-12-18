import { afterEach, describe, expect, it } from 'vitest'
import { descriptionSetRequest } from '../worker/request-input'
import { errorCode, errorText, onBoardChanged, request } from './orca-bridge'
import { session } from './session'

const rejection = (code: string, message: string) => ({ code, message })

describe('errorText', () => {
  it("names Orca's own failures in words", () => {
    expect(errorText(rejection('timeout', 'Request timed out after 30000 ms'))).toBe(
      'The board did not answer in time.'
    )
    expect(errorText(rejection('unavailable', 'worker exited'))).toBe(
      'The board could not start. Reopen the panel to try again.'
    )
  })

  it("passes the worker's refusals through as they are", () => {
    const refused = Object.assign(new Error('Card not found.'), { code: 'action_failed' })
    expect(errorText(refused)).toBe('Card not found.')
    expect(errorCode(refused)).toBe('action_failed')
  })

  it('falls back to a plain sentence when there is nothing readable', () => {
    expect(errorText(rejection('action_failed', '  '))).toBe('Something went wrong. Try again.')
    expect(errorText('boom')).toBe('Something went wrong. Try again.')
    expect(errorCode(null)).toBeUndefined()
  })
})

describe('outside Orca', () => {
  afterEach(() => {
    globalThis.orca = undefined
  })

  it('a request rejects with a readable reason and listening is a no-op', async () => {
    await expect(request('board.load', undefined)).rejects.toThrow(
      'The board runs only inside Orca.'
    )
    const stop = onBoardChanged(() => {})
    expect(stop).not.toThrow()
  })

  it('requests carry a timeout and pushes reach the handler until stopped', async () => {
    const calls: unknown[] = []
    const handlers: ((payload: { epoch: string; revision: number }) => void)[] = []
    globalThis.orca = {
      plugin: {
        request: (name, input, options) => {
          calls.push({ name, input, options })
          return Promise.reject(rejection('timeout', 'late'))
        },
        on: (_event, handler) => {
          handlers.push(handler)
          return { dispose: () => void handlers.splice(handlers.indexOf(handler), 1) }
        }
      }
    }
    await expect(request('board.load', undefined)).rejects.toMatchObject({ code: 'timeout' })
    expect(calls).toEqual([
      { name: 'board.load', input: undefined, options: { timeoutMs: 30_000 } }
    ])
    const heard: unknown[] = []
    const stop = onBoardChanged((push) => heard.push(push))
    handlers.forEach((handler) => handler({ epoch: 'e1', revision: 4 }))
    stop()
    expect(handlers).toHaveLength(0)
    expect(heard).toEqual([{ epoch: 'e1', revision: 4 }])
  })
})

describe('session', () => {
  it('is an id the worker accepts for description saves', () => {
    expect(session).toMatch(/^[0-9a-f]{32}$/)
    expect(() =>
      descriptionSetRequest({ cardId: 'card-notes', text: 'Draft', session, seq: 0 })
    ).not.toThrow()
  })
})
