import { describe, expect, it } from 'vitest'
import { workspaceName } from './workspace-name'

describe('workspaceName', () => {
  it('puts the title where the template says, every time', () => {
    expect(workspaceName('review-{title}', 'Write notes')).toBe('review-Write notes')
    expect(workspaceName('{title} / {title}', 'A')).toBe('A / A')
    expect(workspaceName('fixed name', 'Write notes')).toBe('fixed name')
  })

  it('uses the card title when there is no template, or it is blank', () => {
    expect(workspaceName(undefined, 'Write notes')).toBe('Write notes')
    expect(workspaceName('  \n ', 'Write notes')).toBe('Write notes')
  })

  it('makes one trimmed line', () => {
    expect(workspaceName('  x-{title}  ', 'Fix\n the\tbug \r\n today')).toBe('x-Fix the bug today')
  })

  it('keeps a title with replacement patterns as typed', () => {
    expect(workspaceName('x-{title}', 'Cost $& and $1 and $$')).toBe('x-Cost $& and $1 and $$')
  })

  it('cuts at 80 characters, with no trailing space and no half emoji', () => {
    const plain = workspaceName(undefined, `${'a'.repeat(79)} bcd`)
    expect(plain).toBe('a'.repeat(79))
    const emoji = workspaceName(undefined, '\u{1F600}'.repeat(100))
    expect(emoji?.length).toBeLessThanOrEqual(80)
    expect(() => encodeURIComponent(emoji ?? '')).not.toThrow()
  })

  it('drops the characters Orca refuses in a name', () => {
    expect(workspaceName(undefined, 'a\u200bb\u202ec\u2060d\u0007e')).toBe('abcde')
    // A byte-order mark counts as whitespace, so it becomes a space.
    expect(workspaceName(undefined, 'a\ufeffb')).toBe('a b')
    expect(workspaceName('x-{title}', 'a \u200b b')).toBe('x-a b')
  })

  it('falls back to the title when the template cleans up to nothing', () => {
    expect(workspaceName('\u200b{title}', 'Write notes')).toBe('Write notes')
    expect(workspaceName('\u200b', 'Write notes')).toBe('Write notes')
  })

  it('gives no name at all when nothing readable is left', () => {
    expect(workspaceName(undefined, '\u200b \u202e')).toBeUndefined()
    expect(workspaceName('\u200b', '  ')).toBeUndefined()
  })
})
