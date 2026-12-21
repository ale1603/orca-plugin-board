import { refuse } from './context'
import { hasControl, oneLine, onlyKeys, record } from './fields'
import type { CardLink } from './types'

// Short on purpose: the address goes into the agent's prompt, whose room is 4,096 characters.
export const LINK_URL_MAX = 300
export const LINK_REF_MAX = 200

// A web address of at most `LINK_URL_MAX` characters, on one line, that is http or https.
export function httpUrl(value: unknown, what: string): string {
  if (typeof value !== 'string' || value === '' || value.length > LINK_URL_MAX) {
    return refuse(`${what} must be a web address of at most ${LINK_URL_MAX} characters.`)
  }
  try {
    const { protocol } = new URL(value)
    if (
      (protocol === 'http:' || protocol === 'https:') &&
      !hasControl(value) &&
      !/\s/.test(value)
    ) {
      return value
    }
  } catch {
    // Not an address: refused below.
  }
  return refuse(`${what} must be an http or https address.`)
}

// Where a card came from: the address of the issue and its short name ("group/project#12").
export function cardLink(value: unknown): CardLink {
  const raw = record(value, 'The card link')
  onlyKeys(raw, ['url', 'ref'])
  return {
    url: httpUrl(raw.url, 'The card link'),
    ref: oneLine(raw.ref, 'The card link name', LINK_REF_MAX)
  }
}
