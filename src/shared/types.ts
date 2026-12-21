export type RuleTarget =
  | { mode: 'existing'; workspaceId: string }
  | { mode: 'new'; projectId: string; hostId?: string; nameTemplate?: string }

export type Rule = {
  id: string
  name: string
  enabled: boolean
  agent: string
  prompt: string
  target: RuleTarget
}

export type Column = {
  id: string
  name: string
  rules: Rule[]
}

// Where a card came from: the web address of an imported issue and its short name.
export type CardLink = { url: string; ref: string }

export type Card = {
  id: string
  title: string
  link?: CardLink
  columnId: string
  moveSeq: number
  createdAt: number
  updatedAt: number
}

export type RunState =
  | 'queued'
  | 'launching'
  | 'running'
  | 'needs-you'
  | 'done'
  | 'failed'
  | 'unknown'
  | 'dismissed'

export type Run = {
  id: string
  key: string
  cardId: string
  columnId: string
  ruleId: string
  attempt: number
  // The card's moveSeq when the run was queued; with the attempt it makes `key` unique.
  moveSeq: number
  state: RunState
  terminalId?: string
  workspaceId?: string
  // Orca has named this run's terminal at least once (an event or a listing). Only then does the
  // terminal's absence from `agents.list` mean it is gone: Orca lists an agent once it reports.
  reported?: true
  message?: string
  createdAt: number
  updatedAt: number
}

// The cards array order is the display order within each column.
export type BoardData = {
  version: 1
  revision: number
  columns: Column[]
  cards: Card[]
  runs: Run[]
}
