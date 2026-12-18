// Bundles the panel (React) into `<outdir>/panel.js`, `panel.css` and `panel.html`. The release
// build is not minified: listed plugins may not ship code minified to hide it. The fixture harness
// builds with React's development checks on, so its warnings fail a fixture run. Returns esbuild's
// metafile (the inputs bundled).
import { build } from 'esbuild'
import { copyFile, mkdir } from 'node:fs/promises'
import { join } from 'node:path'

export async function buildPanel(outdir, { development = false } = {}) {
  await mkdir(outdir, { recursive: true })
  // A CSS import in the entry makes esbuild write panel.css next to panel.js.
  const { metafile } = await build({
    entryPoints: ['src/panel/main.tsx'],
    outfile: join(outdir, 'panel.js'),
    bundle: true,
    format: 'iife',
    platform: 'browser',
    target: 'es2022',
    jsx: 'automatic',
    define: { 'process.env.NODE_ENV': development ? '"development"' : '"production"' },
    sourcemap: false,
    metafile: true,
    logLevel: 'warning'
  })
  await copyFile('src/panel/index.html', join(outdir, 'panel.html'))
  return metafile
}
