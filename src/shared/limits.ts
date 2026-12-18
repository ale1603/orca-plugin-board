export const LIMITS = {
  title: 300,
  description: 20000,
  prompt: 2000,
  ruleName: 80,
  columnName: 80,
  cards: 300,
  columns: 50,
  rulesPerColumn: 10,
  historyPerCard: 10,
  queuedRuns: 200,
  runMessage: 200,
  launchPromptCap: 4096,
  // Orca's ids: a workspace, project, host or terminal id up to 1024 characters, an agent id 64.
  externalId: 1024,
  agentId: 64
} as const

// What Orca allows a plugin to store (`orca.storage`). The value cap is measured on the value's
// compact JSON in UTF-8 bytes; the total on the whole store pretty-printed with two spaces.
export const ORCA_STORAGE = {
  valueBytes: 256 * 1024,
  totalBytes: 5 * 1024 * 1024,
  keys: 1024,
  keyLength: 256
} as const

// The plugin stays well inside Orca's caps so a full board can still be saved, recovered and
// kept in step with its runs.
export const BUDGETS = {
  // The `board` value, compact JSON in bytes. Past `soft` nothing may be added; `hard` is the most
  // an edit may leave; a run changing state may use all the way up to Orca's own cap.
  boardSoft: 200 * 1024,
  boardHard: 250 * 1024,
  // All `desc:*` values together, as stored.
  descriptions: 4 * 1024 * 1024
} as const
