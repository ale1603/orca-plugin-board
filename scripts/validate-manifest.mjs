// Offline manifest check. Beyond the JSON Schema it does what `orca plugin validate` does that a
// schema cannot: engines.orca must reach the newest "Since" of every field and value the manifest
// uses, every file it names must exist (so run it after `pnpm build`), and its images must fit
// Orca's limits. It also checks docs/catalog-entry.example.json against the catalog schema and the
// manifest.
// Usage: node scripts/validate-manifest.mjs [dir]   (set ORCA_CLI to also run `plugin validate` with it)
// The tests import `checkManifest`, so the schema is compiled once for all of them.
import Ajv2020 from 'ajv/dist/2020.js'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const readSchema = (name) =>
  JSON.parse(readFileSync(fileURLToPath(new URL(name, import.meta.url)), 'utf8'))
const schema = readSchema('orca-plugin.v2.schema.json')

const version = (text) => text.replace(/^>=/, '').split('.').map(Number)
const isOlder = (a, b) => {
  const [x, y] = [version(a), version(b)]
  const i = x.findIndex((part, index) => part !== y[index])
  return i !== -1 && (x[i] ?? 0) < (y[i] ?? 0)
}
const jsonType = (value) =>
  Array.isArray(value) ? 'array' : value === null ? 'null' : typeof value
const deref = (node) =>
  node.$ref
    ? deref(
        node.$ref
          .slice(2)
          .split('/')
          .reduce((n, key) => n[key], schema)
      )
    : node

// Collects the "Since" of every field and enum value in `data`.
function collectSince(node, data, path, found) {
  node = deref(node)
  if (node['x-orca-since']) found.push({ path, since: node['x-orca-since'] })
  const valueSince = typeof data === 'string' && node['x-orca-enum-since']?.[data]
  if (valueSince) found.push({ path: `${path} = ${data}`, since: valueSince })
  for (const branch of node.anyOf ?? []) {
    if (deref(branch).type === jsonType(data)) collectSince(branch, data, path, found)
  }
  if (Array.isArray(data) && node.items) {
    data.forEach((item, i) => collectSince(node.items, item, `${path}[${i}]`, found))
  } else if (jsonType(data) === 'object') {
    for (const [key, value] of Object.entries(data)) {
      if (node.properties?.[key]) collectSince(node.properties[key], value, `${path}.${key}`, found)
    }
  }
}

const ajv = new Ajv2020({ allErrors: true })
ajv.addKeyword('x-orca-since')
ajv.addKeyword('x-orca-enum-since')
// The catalog schema's only formats, for `updatedAt` (ISO 8601).
ajv.addFormat('date', /^\d{4}-\d{2}-\d{2}$/)
ajv.addFormat('date-time', /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/)
const validateSchema = ajv.compile(schema)
const validateCatalog = ajv.compile(readSchema('orca-catalog.v2.schema.json'))

// What Orca allows of each image a manifest names (plugin-manifest.md; the byte caps as in Orca's
// source). Only PNG is read here, the one format this plugin ships.
const IMAGE_RULES = {
  icon: { maxBytes: 256 * 1024, minWidth: 128, minHeight: 128, square: true },
  cover: { maxBytes: 1024 * 1024, minWidth: 800, minHeight: 500 },
  screenshot: { maxBytes: 1536 * 1024, minWidth: 1280, minHeight: 800 }
}
const IMAGES_MAX_BYTES = 8 * 1024 * 1024
const PNG_SIGNATURE = '89504e470d0a1a0a'
// A PNG's IHDR holds its width and height as big-endian 32-bit numbers at bytes 16 and 20.
const pngSize = (bytes) => [bytes.readUInt32BE(16), bytes.readUInt32BE(20)]
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')

// Adds what is wrong with one image to `errors`; returns its size in bytes.
function checkImage(dir, file, rule, errors) {
  const bytes = readFileSync(join(dir, file))
  if (bytes.subarray(0, 8).toString('hex') !== PNG_SIGNATURE) {
    errors.push(`${file} is not a PNG`)
    return bytes.length
  }
  const [width, height] = pngSize(bytes)
  if (bytes.length > rule.maxBytes) errors.push(`${file} is over ${rule.maxBytes} bytes`)
  if (width < rule.minWidth || height < rule.minHeight) {
    errors.push(`${file} is ${width}x${height}, smaller than ${rule.minWidth}x${rule.minHeight}`)
  }
  if (rule.square && width !== height) errors.push(`${file} is ${width}x${height}, not square`)
  return bytes.length
}

// docs/catalog-entry.example.json, when there is one: a catalog entry for the plugin as it is now.
// Its images are matched to the plugin's own images/ by file name.
function checkCatalogEntry(dir, manifest, errors) {
  const file = join(dir, 'docs', 'catalog-entry.example.json')
  if (!existsSync(file)) return
  const entry = JSON.parse(readFileSync(file, 'utf8'))
  if (
    !validateCatalog({ catalogVersion: 2, name: 'Example', owner: 'example', plugins: [entry] })
  ) {
    for (const { instancePath, message } of validateCatalog.errors) {
      errors.push(`catalog entry${instancePath.replace('/plugins/0', '')} ${message}`)
    }
    return
  }
  const owner = new URL(manifest.repository).pathname.split('/')[1].toLowerCase()
  const kinds = (list) => JSON.stringify([...list].sort())
  const [release] = entry.releases
  const pairs = [
    ['id', entry.id, `${owner}.${manifest.id}`],
    ['source.url', entry.source.url, `${manifest.repository}.git`],
    ['version', release.version, manifest.version],
    ['execution', release.execution, manifest.execution],
    ['minimumOrca', release.minimumOrca, manifest.engines.orca.replace(/^>=/, '')],
    ['name', release.name, manifest.name],
    ['license', release.license, manifest.license],
    ['repository', release.repository, manifest.repository],
    [
      'capabilities',
      kinds(release.capabilities ?? []),
      kinds(manifest.capabilities.map((capability) => capability.kind))
    ]
  ]
  for (const [label, actual, wanted] of pairs) {
    if (actual !== wanted)
      errors.push(`catalog entry ${label} is ${actual}; the manifest says ${wanted}`)
  }
  for (const image of [release.images?.icon, ...(release.images?.screenshots ?? [])]) {
    if (!image) continue
    const own = join('images', basename(image.path))
    const bytes = existsSync(join(dir, own)) ? readFileSync(join(dir, own)) : undefined
    const [width, height] = bytes ? pngSize(bytes) : []
    if (
      !bytes ||
      image.sha256 !== sha256(bytes) ||
      image.width !== width ||
      image.height !== height
    ) {
      errors.push(`catalog image ${image.path} does not match ${own} (sha256, width or height)`)
    }
  }
}

// What is wrong with the plugin in `dir` (empty when nothing is), and notes found on the way.
export function checkManifest(dir) {
  const manifest = JSON.parse(readFileSync(join(dir, 'orca-plugin.json'), 'utf8'))
  const errors = []
  const notes = []
  if (!validateSchema(manifest)) {
    for (const { instancePath, message, params } of validateSchema.errors) {
      const detail = params.additionalProperty ?? params.allowedValues?.join(', ')
      errors.push(`manifest${instancePath} ${message}${detail ? `: ${detail}` : ''}`)
    }
    return { errors, notes }
  }
  const found = []
  collectSince(schema, manifest, 'manifest', found)
  const floor = found.reduce((a, b) => (isOlder(a.since, b.since) ? b : a))
  notes.push(
    `engines.orca ${manifest.engines.orca}; newest Since is ${floor.since} (${floor.path})`
  )
  if (isOlder(manifest.engines.orca, floor.since)) {
    errors.push(
      `engines.orca ${manifest.engines.orca} is older than ${floor.since} (${floor.path})`
    )
  }

  const files = [
    manifest.main,
    ...(manifest.contributes?.panels ?? []).map((panel) => panel.entry),
    manifest.icon,
    manifest.cover?.path,
    ...(manifest.screenshots ?? []).map((shot) => shot.path)
  ]
  for (const file of files.filter(Boolean)) {
    if (!existsSync(join(dir, file))) errors.push(`${file} does not exist`)
  }

  const images = [
    [manifest.icon, IMAGE_RULES.icon],
    [manifest.cover?.path, IMAGE_RULES.cover],
    ...(manifest.screenshots ?? []).map((shot) => [shot.path, IMAGE_RULES.screenshot])
  ].filter(([file]) => file && existsSync(join(dir, file)))
  const total = images.reduce((sum, [file, rule]) => sum + checkImage(dir, file, rule, errors), 0)
  if (total > IMAGES_MAX_BYTES)
    errors.push(`the images together are over ${IMAGES_MAX_BYTES} bytes`)

  checkCatalogEntry(dir, manifest, errors)
  return { errors, notes }
}

// Run as a command, not when imported.
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dir = resolve(process.argv[2] ?? '.')
  const { errors, notes } = checkManifest(dir)
  notes.forEach((note) => console.log(note))

  // The CLI needs no running app for `plugin validate`, but it is optional so `pnpm check` stays
  // the same on every machine. Exit code 2 means the plugin is invalid; anything else is skipped.
  const cli = process.env.ORCA_CLI
  if (cli) {
    // One command string, because `.cmd` files need a shell and Node warns about shell plus an args array.
    const run = spawnSync(`"${cli}" plugin validate "${dir}"`, {
      shell: true,
      timeout: 20_000,
      encoding: 'utf8'
    })
    if (run.status === 0) console.log('orca plugin validate: ok')
    else if (run.status === 2) errors.push(`orca plugin validate:\n${run.stdout}${run.stderr}`)
    else
      console.warn(
        `orca plugin validate skipped (status ${run.status}): ${run.stderr || run.error}`
      )
  }

  if (errors.length > 0) {
    console.error(errors.join('\n'))
    process.exitCode = 1
  } else {
    console.log('manifest ok')
  }
}
