import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { checkManifest } from '../scripts/validate-manifest.mjs'

const root = join(import.meta.dirname, '..')
const script = join(root, 'scripts', 'validate-manifest.mjs')
const shipped = readFileSync(join(root, 'orca-plugin.json'), 'utf8')
const catalogEntry = readFileSync(join(root, 'docs', 'catalog-entry.example.json'), 'utf8')
const IMAGES = ['images/icon.png', 'images/board.png', 'images/card.png']

function edit(from: string, to: string): string {
  const edited = shipped.replace(from, to)
  expect(edited, `the shipped manifest no longer contains ${from}`).not.toBe(shipped)
  return edited
}

// The shipped manifest without `whenHidden` (the newest field it uses) and with `orca` as its
// engines.orca, so an older field or capability is what the check names.
function withoutKeep(orca: string): string {
  const edited = edit('>=1.4.291', orca).replace(',\n        "whenHidden": "keep"', '')
  expect(edited).not.toContain('whenHidden')
  return edited
}

// A folder holding `manifest`, empty built files and the shipped images, minus `omit`, then
// `files` written over them, for `body`; removed after.
function inFolder<T>(
  manifest: string,
  body: (dir: string) => T,
  omit: string[] = [],
  files: Record<string, string | Buffer> = {}
): T {
  const dir = mkdtempSync(join(tmpdir(), 'board-manifest-'))
  try {
    writeFileSync(join(dir, 'orca-plugin.json'), manifest)
    mkdirSync(join(dir, 'dist'))
    mkdirSync(join(dir, 'images'))
    for (const file of ['dist/worker.mjs', 'dist/panel.html']) {
      if (!omit.includes(file)) writeFileSync(join(dir, file), '')
    }
    for (const file of IMAGES) {
      if (!omit.includes(file)) copyFileSync(join(root, file), join(dir, file))
    }
    for (const [file, content] of Object.entries(files)) {
      mkdirSync(dirname(join(dir, file)), { recursive: true })
      writeFileSync(join(dir, file), content)
    }
    return body(dir)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

// In-process: starting Node and compiling the schema for each case took seconds on a busy machine.
const errorsOf = (
  manifest: string,
  omit: string[] = [],
  files: Record<string, string | Buffer> = {}
): string => inFolder(manifest, (dir) => checkManifest(dir).errors.join('\n'), omit, files)

const withCatalog = (entry: string) => ({ 'docs/catalog-entry.example.json': entry })

describe('validate-manifest', () => {
  it('accepts the shipped manifest', () => {
    expect(errorsOf(shipped)).toBe('')
  })

  it('refuses an engines.orca older than whenHidden', () => {
    expect(errorsOf(edit('>=1.4.291', '>=1.4.290'))).toContain('whenHidden')
  })

  it('refuses an engines.orca older than a capability it uses', () => {
    expect(errorsOf(withoutKeep('>=1.4.258'))).toContain('workspace:create')
  })

  it('refuses an engines.orca older than a field it uses', () => {
    const withoutNewCapabilities = withoutKeep('>=1.4.245')
      .replace('    { "kind": "workspace:create" },\n', '')
      .replace('    { "kind": "workspace:write" },\n', '')
      .replace('    { "kind": "agent:launch" },\n', '')
    expect(withoutNewCapabilities).not.toContain('workspace:create')
    expect(withoutNewCapabilities).not.toContain('workspace:write')
    expect(withoutNewCapabilities).not.toContain('agent:launch')
    expect(errorsOf(withoutNewCapabilities)).toContain('panels[0].ui')
  })

  it('refuses a key the schema does not know', () => {
    expect(errorsOf(edit('"pluginApi": 1,', '"pluginApi": 1,\n  "colour": "red",'))).toContain(
      'colour'
    )
  })

  it('refuses a manifest whose built files are missing', () => {
    expect(errorsOf(shipped, ['dist/panel.html'])).toContain('dist/panel.html does not exist')
  })

  it('refuses a screenshot smaller than Orca allows', () => {
    const icon = readFileSync(join(root, 'images/icon.png'))
    expect(errorsOf(shipped, [], { 'images/board.png': icon })).toContain(
      'images/board.png is 128x128, smaller than 1280x800'
    )
  })

  it('refuses an icon that is not a square PNG', () => {
    const screenshot = readFileSync(join(root, 'images/card.png'))
    const errors = errorsOf(shipped, [], { 'images/icon.png': screenshot })
    expect(errors).toMatch(/images\/icon\.png is \d+x\d+, not square/)
    expect(errorsOf(shipped, [], { 'images/icon.png': 'not an image' })).toContain(
      'images/icon.png is not a PNG'
    )
  })

  it('accepts the catalog entry example', () => {
    expect(errorsOf(shipped, [], withCatalog(catalogEntry))).toBe('')
  })

  it('refuses a catalog entry example that differs from the manifest', () => {
    const fewer = catalogEntry.replace(/"storage:own",\s*/, '')
    expect(fewer).not.toBe(catalogEntry)
    expect(errorsOf(shipped, [], withCatalog(fewer))).toContain('catalog entry capabilities')
    const older = catalogEntry.replace('"minimumOrca": "1.4.291"', '"minimumOrca": "1.4.290"')
    expect(older).not.toBe(catalogEntry)
    expect(errorsOf(shipped, [], withCatalog(older))).toContain('catalog entry minimumOrca')
  })

  it('refuses a catalog entry example whose images are not the shipped ones', () => {
    const icon = readFileSync(join(root, 'images/icon.png'))
    expect(
      errorsOf(shipped, [], { ...withCatalog(catalogEntry), 'images/card.png': icon })
    ).toContain('catalog image assets/ale1603.board/card.png does not match')
  })

  it('refuses a catalog entry example the catalog schema refuses', () => {
    const shortCommit = catalogEntry.replace('"commit": "0000000000', '"commit": "')
    expect(shortCommit).not.toBe(catalogEntry)
    expect(errorsOf(shipped, [], withCatalog(shortCommit))).toContain('/releases/0/commit')
  })

  // One run of the command itself, for its exit code and output. Starting Node is slow on a busy
  // machine, hence the longer timeout for this test only.
  it('as a command, exits with 1 and prints what is wrong', { timeout: 30_000 }, () => {
    const result = inFolder(
      shipped,
      (dir) => spawnSync(process.execPath, [script, dir], { encoding: 'utf8' }),
      ['dist/worker.mjs']
    )
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('dist/worker.mjs does not exist')
  })
})
