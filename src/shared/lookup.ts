import { refuse, required } from './context'
import { t } from './i18n'
import { isInFlight } from './run-state'
import type { BoardData, Card, Column, Rule } from './types'

export const findCard = (data: BoardData, cardId: string): Card =>
  required(
    data.cards.find((card) => card.id === cardId),
    t('refuse.cardNotFound')
  )

export const findColumn = (data: BoardData, columnId: string): Column =>
  required(
    data.columns.find((column) => column.id === columnId),
    t('refuse.columnNotFound')
  )

export function findRule(data: BoardData, ruleId: string): { column: Column; rule: Rule } {
  for (const column of data.columns) {
    const rule = column.rules.find((entry) => entry.id === ruleId)
    if (rule) {
      return { column, rule }
    }
  }
  return refuse(t('refuse.ruleNotFound'))
}

export const isRuleOn = (data: BoardData, ruleId: string): boolean =>
  data.columns.some((column) => column.rules.some((rule) => rule.id === ruleId && rule.enabled))

// A card with a run launching or in progress is not deleted: the run would hold its rule, and its
// Dismiss is in the card's drawer.
export const hasRunInFlight = (data: BoardData, cardId: string): boolean =>
  data.runs.some((run) => run.cardId === cardId && isInFlight(run))

export const cardsIn = (cards: readonly Card[], columnId: string): Card[] =>
  cards.filter((card) => card.columnId === columnId)
