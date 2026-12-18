import type { RuleTarget } from './types'

// `toIndex` is the index the card or column has in its list once it has moved.
export type BoardCommand =
  | { type: 'card.add'; columnId: string; title: string }
  | { type: 'card.rename'; cardId: string; title: string }
  | { type: 'card.move'; cardId: string; toColumnId: string; toIndex: number }
  | { type: 'card.delete'; cardId: string }
  | { type: 'column.add'; name: string }
  | { type: 'column.rename'; columnId: string; name: string }
  | { type: 'column.move'; columnId: string; toIndex: number }
  | { type: 'column.delete'; columnId: string; moveCardsTo?: string }
  | {
      type: 'rule.add'
      columnId: string
      name: string
      agent: string
      prompt: string
      target: RuleTarget
      enabled?: boolean
    }
  | {
      type: 'rule.update'
      ruleId: string
      name?: string
      agent?: string
      prompt?: string
      target?: RuleTarget
      enabled?: boolean
    }
  | { type: 'rule.delete'; ruleId: string }
  | { type: 'run.retry'; runId: string }
  | { type: 'run.dismiss'; runId: string }

export type Cmd<T extends BoardCommand['type']> = Extract<BoardCommand, { type: T }>
