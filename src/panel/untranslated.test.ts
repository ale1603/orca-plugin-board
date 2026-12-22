import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// A cheap guard: text a person reads goes through `t()`, so a panel component has no English in its
// JSX text or in the attributes that are read aloud or shown. What may stay is a value that is an
// example, not a word (a host name, a template token).
const DIRS = ['src/panel', 'src/panel/ui']
const EXAMPLES = new Set(['gitlab.example.com', '{title}'])

const files = DIRS.flatMap((dir) =>
  readdirSync(dir)
    .filter((name) => name.endsWith('.tsx') && !name.endsWith('.test.tsx'))
    .map((name) => join(dir, name))
)

describe('the panel components', () => {
  it('are found', () => expect(files.length).toBeGreaterThan(10))

  it('hold no literal text for a person: it is all `t()`', () => {
    const found: string[] = []
    for (const file of files) {
      const lines = readFileSync(file, 'utf8').split('\n')
      lines.forEach((line, index) => {
        const where = `${file}:${index + 1}: ${line.trim()}`
        for (const match of line.matchAll(
          /\b(?:aria-label|placeholder|title|alt|aria-description)="([^"]*[A-Za-z][^"]*)"/g
        )) {
          if (!EXAMPLES.has(match[1] ?? '')) {
            found.push(where)
          }
        }
        // JSX text on one line: `>Some words<`, or a line that is only words.
        if (/>\s*[A-Za-z][^<>{}=]*<\//.test(line) || /^\s+[A-Z][a-z]+( [a-z]+)+[.,]?$/.test(line)) {
          found.push(where)
        }
      })
    }
    expect(found).toEqual([])
  })
})
