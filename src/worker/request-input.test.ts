import { describe, expect, it } from 'vitest'
import { MAX_INPUT_BYTES } from '../shared/protocol'
import {
  checkSize,
  commandRequest,
  descriptionGetRequest,
  descriptionSetRequest,
  gitlabImportRequest,
  gitlabSearchRequest,
  loadRequest,
  noInput,
  RequestError
} from './request-input'

const refusal = (read: () => unknown): unknown => {
  try {
    read()
  } catch (error) {
    return error
  }
  throw new Error('Expected a refusal.')
}

describe('the size of a request', () => {
  it('counts bytes, not characters: 64 KiB of JSON passes, one byte more does not', () => {
    // `{"t":"…"}` is 8 bytes around the text.
    expect(() => checkSize({ t: 'x'.repeat(MAX_INPUT_BYTES - 8) })).not.toThrow()
    expect(() => checkSize({ t: 'x'.repeat(MAX_INPUT_BYTES - 7) })).toThrow(RequestError)
    // 40,000 characters, but 80,000 bytes.
    expect(() => checkSize({ t: 'é'.repeat(40_000) })).toThrow(/too large/)
  })

  it('refuses something that is not JSON, and lets nothing at all through', () => {
    const loop: Record<string, unknown> = {}
    loop.self = loop
    expect(refusal(() => checkSize(loop))).toMatchObject({ code: 'invalid_params' })
    expect(() => checkSize(undefined)).not.toThrow()
  })
})

describe('the shape of a request', () => {
  it('takes no input when none is expected, and an empty object counts as none', () => {
    expect(noInput(undefined)).toBeUndefined()
    expect(noInput(null)).toBeUndefined()
    expect(noInput({})).toBeUndefined()
    expect(refusal(() => noInput({ a: 1 }))).toMatchObject({ code: 'invalid_params' })
    expect(refusal(() => noInput('a'))).toMatchObject({ code: 'invalid_params' })
  })

  it('reads the panel language of a load, or none', () => {
    expect(loadRequest(undefined)).toBeUndefined()
    expect(loadRequest(null)).toBeUndefined()
    expect(loadRequest({ locale: 'es-ES' })).toEqual({ locale: 'es-ES' })
    for (const bad of [
      {},
      { locale: 4 },
      { locale: 'x'.repeat(36) },
      { locale: 'es', more: 1 },
      'es'
    ]) {
      expect(refusal(() => loadRequest(bad))).toMatchObject({ code: 'invalid_params' })
    }
  })

  it('reads a command request and leaves the command itself to be checked later', () => {
    const command = { anything: ['goes'] }
    expect(commandRequest({ command })).toEqual({ command })
    for (const bad of [{ command, extra: 1 }, { command, clientRevision: 3 }, 'command', null]) {
      expect(refusal(() => commandRequest(bad))).toMatchObject({ code: 'invalid_params' })
    }
  })

  it('reads the two description requests', () => {
    expect(descriptionGetRequest({ cardId: 'card-1' })).toEqual({ cardId: 'card-1' })
    expect(
      descriptionSetRequest({ cardId: 'card-1', text: '', session: 'page-1', seq: 0 })
    ).toEqual({
      cardId: 'card-1',
      text: '',
      session: 'page-1',
      seq: 0
    })
    for (const bad of [{ cardId: 'a:b' }, { cardId: 'card-1', extra: true }, {}, 'card-1', null]) {
      expect(refusal(() => descriptionGetRequest(bad))).toMatchObject({ code: 'invalid_params' })
    }
    for (const bad of [
      { cardId: 'card-1', text: 1, session: 'page-1', seq: 1 },
      { cardId: 'card-1', text: 'x', session: 'page-1', seq: -1 },
      { cardId: 'card-1', text: 'x', session: 'not a session', seq: 1 },
      { cardId: 'card-1', text: 'x', seq: 1 },
      { cardId: 'card-1', text: 'x' },
      { cardId: 'card-1', text: 'x', session: 'page-1', seq: 1, more: 1 }
    ]) {
      expect(refusal(() => descriptionSetRequest(bad))).toMatchObject({ code: 'invalid_params' })
    }
  })
})

describe('the GitLab requests', () => {
  it('take a host, a search and the own-issues switch, and refuse anything else', () => {
    expect(
      gitlabSearchRequest({ host: 'gitlab.example.com', query: 'export', mine: false })
    ).toEqual({
      host: 'gitlab.example.com',
      query: 'export',
      mine: false
    })
    for (const bad of [
      { host: 'h', query: 'x' },
      { host: 'h', query: 'x', mine: 'yes' },
      { host: 1, query: 'x', mine: true },
      { host: 'h'.repeat(256), query: 'x', mine: true },
      { host: 'h', query: 'x'.repeat(2001), mine: true },
      { host: 'h', query: 'x', mine: true, more: 1 },
      'text'
    ]) {
      expect(refusal(() => gitlabSearchRequest(bad))).toMatchObject({ code: 'invalid_params' })
    }
  })

  it('take a column and one to twenty issue addresses', () => {
    const url = 'https://gitlab.example.com/a/b/-/issues/1'
    expect(gitlabImportRequest({ columnId: 'col-todo', urls: [url] })).toEqual({
      columnId: 'col-todo',
      urls: [url]
    })
    for (const bad of [
      { columnId: 'col-todo', urls: [] },
      { columnId: 'col-todo', urls: Array.from({ length: 21 }, () => url) },
      { columnId: 'col-todo', urls: [1] },
      { columnId: 'col-todo', urls: [`https://a.example/${'x'.repeat(300)}`] },
      { columnId: 'a:b', urls: [url] },
      { columnId: 'col-todo', urls: url },
      { columnId: 'col-todo' }
    ]) {
      expect(refusal(() => gitlabImportRequest(bad))).toMatchObject({ code: 'invalid_params' })
    }
  })
})
