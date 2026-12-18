import { cutToLine } from '../shared/launch-text'

const NAME_MAX = 80

// Characters Orca refuses in a name (controls, bidi and zero-width marks, fillers, tags).
const HIDDEN: readonly (readonly [number, number])[] = [
  [0x00, 0x1f],
  [0x7f, 0x9f],
  [0xad, 0xad],
  [0x34f, 0x34f],
  [0x61c, 0x61c],
  [0x115f, 0x1160],
  [0x17b4, 0x17b5],
  [0x180b, 0x180f],
  [0x200b, 0x200f],
  [0x2028, 0x202e],
  [0x2060, 0x206f],
  [0x2800, 0x2800],
  [0x3164, 0x3164],
  [0xfe00, 0xfe0f],
  [0xfeff, 0xfeff],
  [0xffa0, 0xffa0],
  [0xfff0, 0xfffb],
  [0x1d173, 0x1d17a],
  [0xe0000, 0xe0fff]
]

const isHidden = (char: string): boolean => {
  const code = char.codePointAt(0) ?? 0
  return HIDDEN.some(([low, high]) => code >= low && code <= high)
}

// Whitespace (newlines included) becomes one space first, so only invisible characters are dropped.
const plain = (value: string): string =>
  cutToLine(
    [...value.replace(/\s+/g, ' ')].filter((char) => !isHidden(char)).join(''),
    NAME_MAX
  ).trim()

// The workspace name for a run: the rule's template with `{title}` replaced, else the card title.
// Undefined (let Orca pick a name) only when both come out blank.
export function workspaceName(template: string | undefined, title: string): string | undefined {
  // A replacer function, so `$&` and the like in a title stay literal.
  const filled = template === undefined ? '' : plain(template.replaceAll('{title}', () => title))
  return filled || plain(title) || undefined
}
