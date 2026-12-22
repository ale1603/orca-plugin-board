import { refuse, type Ctx } from './context'
import { LIMITS } from './limits'
import { t } from './i18n'
import { findColumn } from './lookup'
import type { BoardData, Card, CardLink } from './types'

export type CardToImport = { title: string; link: CardLink }

// Adds a card for each entry at the foot of the column, unless a card already has its link. It
// queues nothing: importing twenty issues into a column with rules must not start twenty agents,
// so a card starts them when it is moved into a column, as any other does.
export function importCards(
  data: BoardData,
  columnId: string,
  entries: readonly CardToImport[],
  ctx: Ctx
): { data: BoardData; added: { cardId: string; url: string }[]; skipped: number } {
  const column = findColumn(data, columnId)
  const known = new Set(data.cards.flatMap((card) => (card.link ? [card.link.url] : [])))
  const fresh = entries.filter((entry) => {
    const isNew = !known.has(entry.link.url)
    known.add(entry.link.url)
    return isNew
  })
  const room = LIMITS.cards - data.cards.length
  if (fresh.length > room) {
    refuse(t('refuse.importRoom', { n: Math.max(room, 0), max: LIMITS.cards }))
  }
  const made = fresh.map((entry) => ({
    entry,
    card: {
      id: ctx.newId(),
      title: entry.title,
      link: entry.link,
      columnId: column.id,
      moveSeq: 1,
      createdAt: ctx.now,
      updatedAt: ctx.now
    } satisfies Card
  }))
  return {
    data: { ...data, cards: [...data.cards, ...made.map(({ card }) => card)] },
    added: made.map(({ card, entry }) => ({ cardId: card.id, url: entry.link.url })),
    skipped: entries.length - fresh.length
  }
}
