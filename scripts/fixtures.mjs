// `pnpm fixtures`: builds the panel with React's development checks into .fixture-out/panel
// (`pnpm fixtures --release`: as shipped, without them), bundles the harness (its TypeScript
// imports the worker sources, which Node cannot resolve on its own) and runs it in headless
// Chrome. Screenshots land in .fixture-out/.
// `pnpm images` (`--images`): the same with the panel as shipped, running test/fixtures/images.ts,
// which writes the README and listing images to images/.
import { build } from 'esbuild'
import { rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { buildPanel } from './panel-build.mjs'

const out = '.fixture-out'
const images = process.argv.includes('--images')
await rm(out, { recursive: true, force: true })
await buildPanel(`${out}/panel`, {
  development: !images && !process.argv.includes('--release')
})
await build({
  entryPoints: [images ? 'test/fixtures/images.ts' : 'test/fixtures/run.ts'],
  outfile: `${out}/run.mjs`,
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node22',
  packages: 'external',
  logLevel: 'warning'
})
await import(pathToFileURL(resolve(out, 'run.mjs')).href)
