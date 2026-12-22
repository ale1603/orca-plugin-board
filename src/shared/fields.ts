import { refuse } from './context'
import { t } from './i18n'
import { LIMITS } from './limits'

// Entity ids never contain ':' because a run key joins them with it.
const ENTITY_ID = /^[A-Za-z0-9_-]{1,64}$/

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

export function record(value: unknown, what: string): Record<string, unknown> {
  return isRecord(value) ? value : refuse(t('field.object', { what }))
}

// Fields set to undefined count as absent, as they do once the command went through JSON.
export function onlyKeys(value: Record<string, unknown>, allowed: readonly string[]): void {
  const extra = Object.keys(value).find((key) => value[key] !== undefined && !allowed.includes(key))
  if (extra !== undefined) {
    refuse(t('field.notAllowed'))
  }
}

export function entityId(value: unknown, what: string): string {
  return typeof value === 'string' && ENTITY_ID.test(value)
    ? value
    : refuse(t('field.badId', { what }))
}

// ESC and the other control characters, and the marks that reorder text (bidi marks, embeddings,
// isolates): they would reach a terminal as escape sequences or make a label read differently
// from what it says. `keep` lists the controls a field may hold (a prompt: newline and tab).
export function hasControl(text: string, keep = ''): boolean {
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0
    const control =
      code < 0x20 ||
      (code >= 0x7f && code <= 0x9f) ||
      code === 0x61c ||
      code === 0x200e ||
      code === 0x200f ||
      (code >= 0x202a && code <= 0x202e) ||
      (code >= 0x2066 && code <= 0x2069)
    if (control && !keep.includes(char)) {
      return true
    }
  }
  return false
}

function textOf(
  value: unknown,
  what: string,
  max: number,
  normalize: (text: string) => string,
  keep = ''
) {
  if (typeof value !== 'string') {
    return refuse(t('field.text', { what }))
  }
  const text = normalize(value)
  if (!text) {
    return refuse(t('field.empty', { what }))
  }
  if (hasControl(text, keep)) {
    return refuse(t('field.control', { what }))
  }
  return text.length > max ? refuse(t('field.tooLong', { what, max })) : text
}

// Single-line text: whitespace, newlines included, collapses to one space.
export const oneLine = (value: unknown, what: string, max: number): string =>
  textOf(value, what, max, (text) => text.replace(/\s+/g, ' ').trim())

// Newlines and tabs stay; any other control character is refused.
export const multiLine = (value: unknown, what: string, max: number): string =>
  textOf(value, what, max, (text) => text.trim(), '\n\t')

// An id Orca gave out (workspace, project, host, terminal): kept as is, only bounded and one line.
export const externalId = (value: unknown, what: string, max: number = LIMITS.externalId): string =>
  textOf(value, what, max, (raw) => raw.trim())

// Orca's agent ids are at most 64 characters.
export const agentId = (value: unknown, what: string): string =>
  externalId(value, what, LIMITS.agentId)

export function position(value: unknown): number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0
    ? value
    : refuse(t('field.position'))
}

export const flag = (value: unknown, what: string): boolean =>
  typeof value === 'boolean' ? value : refuse(t('field.flag', { what }))

export const optional = <T>(value: unknown, parse: (value: unknown) => T): T | undefined =>
  value === undefined ? undefined : parse(value)
