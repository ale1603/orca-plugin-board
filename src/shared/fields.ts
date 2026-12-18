import { refuse } from './context'
import { LIMITS } from './limits'

// Entity ids never contain ':' because a run key joins them with it.
const ENTITY_ID = /^[A-Za-z0-9_-]{1,64}$/

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

export function record(value: unknown, what: string): Record<string, unknown> {
  return isRecord(value) ? value : refuse(`${what} must be an object.`)
}

// Fields set to undefined count as absent, as they do once the command went through JSON.
export function onlyKeys(value: Record<string, unknown>, allowed: readonly string[]): void {
  const extra = Object.keys(value).find((key) => value[key] !== undefined && !allowed.includes(key))
  if (extra !== undefined) {
    refuse('The command has a field that is not allowed.')
  }
}

export function entityId(value: unknown, what: string): string {
  return typeof value === 'string' && ENTITY_ID.test(value)
    ? value
    : refuse(`${what} is not a valid id.`)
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

export const CONTROL_REFUSAL = 'cannot contain control characters or text-direction marks.'

function textOf(
  value: unknown,
  what: string,
  max: number,
  normalize: (text: string) => string,
  keep = ''
) {
  if (typeof value !== 'string') {
    return refuse(`${what} must be text.`)
  }
  const text = normalize(value)
  if (!text) {
    return refuse(`${what} cannot be empty.`)
  }
  if (hasControl(text, keep)) {
    return refuse(`${what} ${CONTROL_REFUSAL}`)
  }
  return text.length > max ? refuse(`${what} is too long (at most ${max} characters).`) : text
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
    : refuse('The position must be a whole number, zero or more.')
}

export const flag = (value: unknown, what: string): boolean =>
  typeof value === 'boolean' ? value : refuse(`${what} must be true or false.`)

export const optional = <T>(value: unknown, parse: (value: unknown) => T): T | undefined =>
  value === undefined ? undefined : parse(value)
