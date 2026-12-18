import type { Cmd } from './command-types'
import { refuse, type Applied, type Ctx } from './context'
import { LIMITS } from './limits'
import { cardsIn, findCard, findColumn, hasRunInFlight } from './lookup'
import { dropQueuedRuns, enqueueForMove } from './queue'
import type { BoardData, Card } from './types'

export function addCard(data: BoardData, command: Cmd<'card.add'>, ctx: Ctx): Applied {
  const column = findColumn(data, command.columnId)
  if (data.cards.length >= LIMITS.cards) {
    refuse(`The board is full (at most ${LIMITS.cards} cards).`)
  }
  const card: Card = {
    id: ctx.newId(),
    title: command.title,
    columnId: column.id,
    moveSeq: 1,
    createdAt: ctx.now,
    updatedAt: ctx.now
  }
  return enqueueForMove({ ...data, cards: [...data.cards, card] }, card.id, column.id, ctx)
}

export function renameCard(data: BoardData, command: Cmd<'card.rename'>, ctx: Ctx): Applied {
  findCard(data, command.cardId)
  const cards = data.cards.map((card) =>
    card.id === command.cardId ? { ...card, title: command.title, updatedAt: ctx.now } : card
  )
  return { data: { ...data, cards }, queued: [] }
}

export function moveCard(data: BoardData, command: Cmd<'card.move'>, ctx: Ctx): Applied {
  const card = findCard(data, command.cardId)
  const target = findColumn(data, command.toColumnId)
  const rest = data.cards.filter((entry) => entry.id !== card.id)
  const siblings = cardsIn(rest, target.id)
  const sameColumn = card.columnId === target.id
  if (command.toIndex > siblings.length) {
    refuse('That position does not exist in the column.')
  }
  if (sameColumn && command.toIndex === cardsIn(data.cards, target.id).indexOf(card)) {
    refuse('The card is already there.')
  }
  const moved: Card = sameColumn
    ? { ...card, updatedAt: ctx.now }
    : { ...card, columnId: target.id, moveSeq: card.moveSeq + 1, updatedAt: ctx.now }
  // The cards array holds every column interleaved; only the order within a column matters, so
  // insert before the card that now follows, or at the end.
  const before = siblings[command.toIndex]
  const at = before ? rest.indexOf(before) : rest.length
  const next = { ...data, cards: rest.toSpliced(at, 0, moved) }
  return sameColumn ? { data: next, queued: [] } : enqueueForMove(next, moved.id, target.id, ctx)
}

export function deleteCard(data: BoardData, command: Cmd<'card.delete'>): Applied {
  findCard(data, command.cardId)
  if (hasRunInFlight(data, command.cardId)) {
    refuse('This card has a run in progress. Dismiss it under Runs in the card first.')
  }
  const next = { ...data, cards: data.cards.filter((card) => card.id !== command.cardId) }
  return { data: dropQueuedRuns(next, (run) => run.cardId === command.cardId), queued: [] }
}
