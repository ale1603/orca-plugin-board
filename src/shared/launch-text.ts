import { LINK_URL_MAX } from './card-link'
import { LIMITS } from './limits'
import type { Card, Column, Rule } from './types'

export const TRUNCATION_NOTE = '[Description shortened to fit the prompt limit.]'

// Never leaves half a surrogate pair at a cut.
export function cut(value: string, length: number): string {
  const last = value.charCodeAt(length - 1)
  return value.slice(0, last >= 0xd800 && last <= 0xdbff ? length - 1 : length)
}

// Text on one line, cut to `max` (not the field parser of the same name in `fields.ts`).
export const cutToLine = (value: string, max: number): string =>
  cut(value.replace(/\s+/g, ' ').trim(), max)

// The rule's prompt always comes first and whole; the card block follows it, so card text can
// neither remove nor reorder the instructions. Card text is data the person typed and is not
// escaped. Each part is capped here as well, so the total stays within `launchPromptCap` even if
// a stored value is out of limits.
export function buildLaunchPrompt(input: {
  rule: Pick<Rule, 'prompt'>
  card: Pick<Card, 'title' | 'link'>
  column: Pick<Column, 'name'>
  description: string
}): string {
  const head = [
    cut(input.rule.prompt.trim(), LIMITS.prompt),
    '',
    `Card: ${cutToLine(input.card.title, LIMITS.title)}`,
    ...(input.card.link ? [`Link: ${cut(input.card.link.url, LINK_URL_MAX)}`] : []),
    `Column: ${cutToLine(input.column.name, LIMITS.columnName)}`
  ].join('\n')
  const body = input.description.trim()
  if (!body) {
    return head
  }
  const label = '\n\nDescription:\n'
  const room = LIMITS.launchPromptCap - head.length - label.length
  if (body.length <= room) {
    return head + label + body
  }
  return `${head}${label}${cut(body, room - TRUNCATION_NOTE.length - 1)}\n${TRUNCATION_NOTE}`
}
