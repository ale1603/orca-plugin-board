import { describe, expect, it } from 'vitest'
import { LIMITS } from './limits'
import {
  cleanLine,
  cleanText,
  isHostName,
  issueEndpoint,
  issueTarget,
  parseIssue,
  parseIssues,
  searchEndpoint
} from './gitlab'

const issue = (overrides: Record<string, unknown> = {}) => ({
  iid: 12,
  title: 'Export fails on empty tables',
  description: 'Steps:\n1. Open the export\n2. Press Go',
  web_url: 'https://gitlab.example.com/team/tools/-/issues/12',
  references: { full: 'team/tools#12' },
  labels: ['bug', 'export'],
  ...overrides
})

describe('text that comes from GitLab', () => {
  it('turns control characters and direction marks into spaces on a line', () => {
    expect(cleanLine('a\u001b[31mb\u202ec\nd\t e', 100)).toBe('a [31mb c d e')
  })

  it('keeps newlines and tabs in a text, with Windows line ends made plain', () => {
    expect(cleanText('one\r\ntwo\tthree\u0007\rfour', 100)).toBe('one\ntwo\tthree \nfour')
  })

  it('cuts to the limit without splitting a pair', () => {
    expect(cleanLine('😀😀😀', 3)).toBe('😀')
    expect(cleanText('x'.repeat(50), 10)).toHaveLength(10)
  })
})

describe('a pasted issue address', () => {
  it('names the host, the project (nested groups too) and the number', () => {
    expect(issueTarget('https://gitlab.example.com/team/sub/tools/-/issues/12')).toEqual({
      host: 'gitlab.example.com',
      project: 'team/sub/tools',
      iid: 12
    })
    expect(issueTarget('  http://host:8443/a/b/-/work_items/7?x=1#note_2 ')).toEqual({
      host: 'host:8443',
      project: 'a/b',
      iid: 7
    })
  })

  it('is not read from anything else', () => {
    expect(issueTarget('export fails')).toBeUndefined()
    expect(issueTarget('https://gitlab.example.com/team/tools')).toBeUndefined()
    expect(issueTarget('https://gitlab.example.com/team/tools/-/merge_requests/3')).toBeUndefined()
    expect(issueTarget('ftp://gitlab.example.com/team/tools/-/issues/3')).toBeUndefined()
  })

  it('becomes the API path with the project encoded', () => {
    expect(issueEndpoint({ host: 'h', project: 'team/sub/tools', iid: 12 })).toBe(
      'projects/team%2Fsub%2Ftools/issues/12'
    )
  })
})

describe('the search path', () => {
  it('asks for open issues, newest first, at most twenty', () => {
    expect(searchEndpoint('', true)).toBe(
      'issues?scope=assigned_to_me&state=opened&order_by=updated_at&per_page=20'
    )
    expect(searchEndpoint('a&b=c d', false)).toBe(
      'issues?scope=all&state=opened&order_by=updated_at&per_page=20&search=a%26b%3Dc%20d'
    )
  })
})

describe('host names', () => {
  it('accepts a name with an optional port and refuses anything that could be an option', () => {
    expect(isHostName('gitlab.example.com')).toBe(true)
    expect(isHostName('localhost:8080')).toBe(true)
    expect(isHostName('-evil')).toBe(false)
    expect(isHostName('a b')).toBe(false)
    expect(isHostName('https://a')).toBe(false)
    expect(isHostName('')).toBe(false)
    expect(isHostName(`${'a'.repeat(256)}`)).toBe(false)
  })
})

describe('an issue as GitLab sends it', () => {
  it('becomes an item with its address, short name, title, labels and text', () => {
    expect(parseIssue(issue())).toEqual({
      url: 'https://gitlab.example.com/team/tools/-/issues/12',
      ref: 'team/tools#12',
      title: 'Export fails on empty tables',
      labels: ['bug', 'export'],
      description: 'Steps:\n1. Open the export\n2. Press Go'
    })
  })

  it('falls back to the number for the short name, and to it for a blank title', () => {
    expect(parseIssue(issue({ references: undefined, title: '  ' }))).toMatchObject({
      ref: '#12',
      title: '#12'
    })
  })

  it('treats a missing or null description as none', () => {
    expect(parseIssue(issue({ description: null }))?.description).toBe('')
  })

  it('cuts the title and the text to what a card holds', () => {
    const item = parseIssue(
      issue({ title: 'T'.repeat(500), description: 'D'.repeat(LIMITS.description + 50) })
    )
    expect(item?.title).toHaveLength(LIMITS.title)
    expect(item?.description).toHaveLength(LIMITS.description)
  })

  it('leaves out an issue without a usable address or name', () => {
    expect(parseIssue(issue({ web_url: undefined }))).toBeUndefined()
    expect(parseIssue(issue({ web_url: 'javascript:alert(1)' }))).toBeUndefined()
    expect(parseIssue(issue({ web_url: `https://h.example/${'x'.repeat(300)}` }))).toBeUndefined()
    expect(parseIssue(issue({ references: undefined, iid: undefined }))).toBeUndefined()
    expect(parseIssue('text')).toBeUndefined()
    expect(parseIssue(null)).toBeUndefined()
  })

  it('keeps at most twenty labels, cleaned, and drops what is not text', () => {
    const labels = [...Array.from({ length: 30 }, (_, index) => `l${index}`), 7, ' ']
    expect(parseIssue(issue({ labels }))?.labels).toHaveLength(20)
  })
})

describe('GitLab’s answer', () => {
  it('is a list of issues, or one issue, and the unusable ones are skipped', () => {
    expect(parseIssues(JSON.stringify([issue(), { nope: true }, issue({ iid: 13 })]))).toHaveLength(
      2
    )
    expect(parseIssues(JSON.stringify(issue()))).toHaveLength(1)
  })

  it('rejects text that is not JSON', () => {
    expect(() => parseIssues('<html>')).toThrow(SyntaxError)
  })
})
