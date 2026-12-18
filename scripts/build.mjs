// Bundles the worker and the panel into dist/. Output is not minified: listed plugins may not ship
// code that is minified to hide it. dist/THIRD_PARTY_NOTICES.txt holds the license of every
// package bundled, since esbuild keeps only some of their license comments.
import { build } from 'esbuild'
import { readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { buildPanel } from './panel-build.mjs'

await rm('dist', { recursive: true, force: true })

const worker = await build({
  entryPoints: ['src/worker/main.ts'],
  outfile: 'dist/worker.mjs',
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node22',
  metafile: true
})

const panel = await buildPanel('dist')

// `node_modules/.pnpm/x@1/node_modules/x/lib/a.js` -> `node_modules/.pnpm/x@1/node_modules/x`
const packageDir = (input) => input.match(/^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//)?.[1]
const dirs = new Set(
  [worker.metafile, panel].flatMap((meta) => Object.keys(meta.inputs).map(packageDir))
)
const notices = []
for (const dir of [...dirs].filter(Boolean)) {
  const { name, version, license } = JSON.parse(await readFile(join(dir, 'package.json'), 'utf8'))
  const file = (await readdir(dir)).find((entry) => /^licen[cs]e/i.test(entry))
  if (!file) throw new Error(`${name} ships no license file to keep in the notices`)
  const text = (await readFile(join(dir, file), 'utf8')).trim()
  notices.push({ name, text: `${name} ${version} (${license})\n\n${text}` })
}
notices.sort((a, b) => a.name.localeCompare(b.name))
await writeFile(
  'dist/THIRD_PARTY_NOTICES.txt',
  `dist/ bundles the following packages. Their licenses follow.\n\n${notices
    .map((notice) => notice.text)
    .join(`\n\n${'-'.repeat(72)}\n\n`)}\n`
)
