import { describe, expect, it } from 'vitest'
import { LIMITS } from '../shared/limits'
import { renderMarkdown } from './markdown'

// Nothing in the preview may load, run or navigate. Text is escaped, so every `<` left is a tag:
// none may be one that fetches or follows an address, or carry an address or a handler.
const DANGER =
  /^<\/?(?:a|img|script|iframe|object|embed|video|audio|source|link|style|form|svg)\b|\s(?:href|src|on\w+)\s*=/i
const live = (html: string): string[] =>
  (html.match(/<[^>]*>/g) ?? []).filter((tag) => DANGER.test(tag))

describe('renderMarkdown', () => {
  it('draws ordinary Markdown', () => {
    expect(renderMarkdown('# Plan\n\n- one\n- **two**\n\n`code`')).toBe(
      '<h1>Plan</h1>\n<ul>\n<li>one</li>\n<li><strong>two</strong></li>\n</ul>\n<p><code>code</code></p>\n'
    )
  })

  it('shows raw HTML as text', () => {
    const html = renderMarkdown(
      '<script>alert(1)</script>\n\n<img src=x onerror=alert(1)> <b>bold</b>'
    )
    expect(live(html)).toEqual([])
    expect(html).not.toContain('<b>')
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;')
  })

  it('shows an http, https or mailto link as text with its address, never as a link', () => {
    expect(renderMarkdown('[the docs](https://example.com/a?b=1&c=2)')).toBe(
      '<p><span class="md-link">the docs</span> <span class="md-url">https://example.com/a?b=1&amp;c=2</span></p>\n'
    )
    expect(renderMarkdown('[old](http://example.com)')).toContain(
      '<span class="md-url">http://example.com</span>'
    )
    expect(renderMarkdown('[write](mailto:someone@example.com)')).toContain(
      '<span class="md-link">write</span> <span class="md-url">mailto:someone@example.com</span>'
    )
  })

  it('does not repeat the address of an autolink, which is its own text', () => {
    expect(renderMarkdown('<https://example.com/x>')).toBe(
      '<p><span class="md-link">https://example.com/x</span></p>\n'
    )
  })

  it('leaves every other kind of address as plain text', () => {
    for (const url of [
      'javascript:alert(1)',
      'JaVaScRiPt:alert(1)',
      "javascript:alert('https://example.com')",
      '&#x6A;avascript:alert(1)',
      'vbscript:msgbox(1)',
      'data:text/html,<b>x</b>',
      'data:image/png;base64,AAAA',
      'file:///etc/hosts',
      '/relative/path',
      'notes.md',
      '//example.com/x'
    ]) {
      for (const source of [`[x](${url})`, `![x](${url})`, `<${url}>`, `[x]\n\n[x]: ${url}`]) {
        const html = renderMarkdown(source)
        expect(live(html), source).toEqual([])
        expect(html, source).not.toContain('md-link')
        expect(html, source).not.toContain('md-image')
      }
    }
  })

  it('shows an image as its description and address, never loading it', () => {
    expect(renderMarkdown('![a *chart* of <b>runs</b>](https://example.com/chart.png)')).toBe(
      '<p><span class="md-image">Image: a chart of &lt;b&gt;runs&lt;/b&gt;</span> <span class="md-url">https://example.com/chart.png</span></p>\n'
    )
    expect(renderMarkdown('![](https://example.com/x.png)')).toContain('Image: no description')
  })

  it('escapes what a link or image carries into the text', () => {
    const html = renderMarkdown(
      '[a](https://example.com/"><b>x) ![b"<i>](https://example.com/"onload=x)'
    )
    expect(live(html)).toEqual([])
    expect(html).not.toMatch(/<(?:b|i)>/)
  })

  it('draws at most the longest description the worker stores', () => {
    const html = renderMarkdown(`${'a'.repeat(LIMITS.description)}TAIL`)
    expect(html).toContain('a'.repeat(LIMITS.description))
    expect(html).not.toContain('TAIL')
  })

  const size = LIMITS.description
  it.each([
    ['list markers', '- '.repeat(size / 2)],
    ['quote markers', '>'.repeat(size)],
    [
      'deep lists',
      Array.from({ length: 400 }, (_, depth) => `${'  '.repeat(depth)}- level ${depth}`).join('\n')
    ],
    ['open emphasis', '*a **a '.repeat(size / 7)],
    ['open brackets', '['.repeat(size / 2) + ']('.repeat(size / 4)],
    ['script links', '[x](javascript:alert(1)) '.repeat(size / 25)],
    ['raw links', '<a href="javascript:x">'.repeat(size / 23)],
    ['one long line', 'x'.repeat(size)],
    ['backticks', '`'.repeat(size)],
    ['tables', '|a|b|\n|-|-|\n'.repeat(size / 12)]
  ])('stays inert and does not freeze on %s of the longest size', (_name, document) => {
    // CPU time, not the clock: on a busy machine the wait for a core does not count. The cheaper
    // of two renders, so a garbage collection does not either. These take tens of milliseconds; a
    // backtracking case takes seconds.
    const cpuMs = (): number => {
      const started = process.cpuUsage()
      expect(live(renderMarkdown(document))).toEqual([])
      const { user, system } = process.cpuUsage(started)
      return (user + system) / 1000
    }
    expect(Math.min(cpuMs(), cpuMs())).toBeLessThan(1000)
  })
})
