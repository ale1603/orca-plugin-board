import { refuse } from './context'
import { hasControl, oneLine, onlyKeys, record } from './fields'
import { t } from './i18n'
import type { CardLink } from './types'

// Short on purpose: the address goes into the agent's prompt, whose room is 4,096 characters.
export const LINK_URL_MAX = 300
export const LINK_REF_MAX = 200

// A web address of at most `LINK_URL_MAX` characters, on one line, that is http or https.
export function httpUrl(value: unknown, what: string): string {
  if (typeof value !== 'string' || value === '' || value.length > LINK_URL_MAX) {
    return refuse(t('field.webAddress', { what, max: LINK_URL_MAX }))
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
  return refuse(t('field.httpAddress', { what }))
}

// Where a card came from: the address of the issue and its short name ("group/project#12").
export function cardLink(value: unknown): CardLink {
  const raw = record(value, t('subject.cardLink'))
  onlyKeys(raw, ['url', 'ref'])
  return {
    url: httpUrl(raw.url, t('subject.cardLink')),
    ref: oneLine(raw.ref, t('subject.cardLinkName'), LINK_REF_MAX)
  }
}
