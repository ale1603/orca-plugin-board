import { isRecord } from '../shared/fields'

export const CURRENT_VERSION = 1

// Each entry turns a board saved at that version into the current shape. When the stored shape
// changes: bump CURRENT_VERSION, make the old entry convert to the new shape, and add an identity
// entry for the new version.
export type Migrations = Record<number, (stored: Record<string, unknown>) => unknown>

export const MIGRATIONS: Migrations = { 1: (stored) => stored }

export type Migrated =
  | { kind: 'ready'; value: unknown }
  | { kind: 'newer'; version: number }
  | { kind: 'invalid'; error: string }

const invalid = (error: string): Migrated => ({ kind: 'invalid', error })

export function migrateBoard(stored: unknown, migrations: Migrations = MIGRATIONS): Migrated {
  if (!isRecord(stored)) {
    return invalid('The saved board is not an object.')
  }
  const { version } = stored
  if (typeof version !== 'number' || !Number.isSafeInteger(version)) {
    return invalid('The saved board has no version number.')
  }
  if (version > CURRENT_VERSION) {
    return { kind: 'newer', version }
  }
  const step = migrations[version]
  if (!step) {
    return invalid(`The saved board has version ${version}, which this plugin cannot read.`)
  }
  try {
    return { kind: 'ready', value: step(stored) }
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    return invalid(`Moving the saved board from version ${version} failed: ${reason}`)
  }
}
