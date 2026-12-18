import assert from 'node:assert/strict'
import type { Locator, Page } from 'playwright-core'
import type { BoardCommand } from '../../src/shared/commands'
import type { BoardData } from '../../src/shared/types'
import type { FakeStorage } from '../fake-storage'
import type { Scenario } from './harness'
import { column } from './page-helpers'

// Pointer and keyboard drags as a person makes them, and what to read back afterwards.

export type Point = { x: number; y: number }

async function box(locator: Locator) {
  const found = await locator.boundingBox()
  assert.ok(found, 'the element is on screen')
  return found
}

export async function middleOf(locator: Locator): Promise<Point> {
  const found = await box(locator)
  return { x: found.x + found.width / 2, y: found.y + found.height / 2 }
}

// Just inside the top of an element: a card dropped there lands before it.
export async function topOf(locator: Locator): Promise<Point> {
  const found = await box(locator)
  return { x: found.x + found.width / 2, y: found.y + 3 }
}

// The empty room below a column's last card: a card dropped there lands at the end.
export async function belowCards(page: Page, name: string): Promise<Point> {
  const found = await box(column(page, name))
  return { x: found.x + found.width / 2, y: found.y + found.height - 30 }
}

// Presses on the card and moves past the distance that picks it up, without releasing.
export async function grab(page: Page, card: Locator): Promise<void> {
  const at = await middleOf(card)
  await page.mouse.move(at.x, at.y)
  await page.mouse.down()
  await page.mouse.move(at.x + 4, at.y + 5, { steps: 3 })
}

export const moveTo = (page: Page, point: Point, steps = 12): Promise<void> =>
  page.mouse.move(point.x, point.y, { steps })

export async function dragTo(page: Page, card: Locator, point: Point): Promise<void> {
  await grab(page, card)
  await moveTo(page, point)
  await page.mouse.up()
}

// No card carried, no overlay, and no change waiting for the worker.
export async function settled(page: Page): Promise<void> {
  await page.locator('.card-overlay').waitFor({ state: 'detached', timeout: 5_000 })
  await page.locator('.board.is-ready:not(.is-dragging)').waitFor({ timeout: 5_000 })
}

export const placeholder = (page: Page): Locator => page.locator('.card.is-placeholder')
export const overlay = (page: Page): Locator => page.locator('.card-overlay')
// What the drag's own polite live region says (search and messages have theirs).
export const liveText = (page: Page): Promise<string | null> =>
  page.locator('main [aria-live="polite"]').textContent()

// The commands the page sent, in order.
export const commandsSent = (scenario: Scenario): unknown[] =>
  scenario.requests
    .filter((entry) => entry.name === 'board.command')
    .map((entry) =>
      typeof entry.input === 'object' && entry.input
        ? Reflect.get(entry.input, 'command')
        : undefined
    )

export const move = (cardId: string, toColumnId: string, toIndex: number): BoardCommand => ({
  type: 'card.move',
  cardId,
  toColumnId,
  toIndex
})

export const cardOf = (board: BoardData, cardId: string) =>
  board.cards.find((entry) => entry.id === cardId)

// From now on, counts the animations the page starts by script (the drop glide is one; CSS
// transitions are not counted).
export const countAnimations = (page: Page): Promise<void> =>
  page.evaluate(() => {
    const animate = Element.prototype.animate
    const counter = document.documentElement.dataset
    counter.animations = '0'
    Element.prototype.animate = function (this: Element, ...args: Parameters<Element['animate']>) {
      counter.animations = String(Number(counter.animations) + 1)
      return animate.apply(this, args)
    }
  })

export const animationsStarted = (page: Page): Promise<number> =>
  page.evaluate(() => Number(document.documentElement.dataset.animations))

export const focusedCardId = (page: Page): Promise<string | undefined> =>
  page.evaluate(() =>
    document.activeElement instanceof HTMLElement
      ? document.activeElement.dataset.cardId
      : undefined
  )

const T = 1_700_000_000_000

// Todo, Doing, Review and Done with no rules and the given card titles. Ids are the column's
// name and a number: todo-1, todo-2, doing-1...
export function plainBoard(
  titles: Partial<Record<'Todo' | 'Doing' | 'Review' | 'Done', string[]>>
) {
  const names = ['Todo', 'Doing', 'Review', 'Done'] as const
  return (storage: FakeStorage): void => {
    const data: BoardData = {
      version: 1,
      revision: 1,
      columns: names.map((name) => ({ id: `col-${name.toLowerCase()}`, name, rules: [] })),
      cards: names.flatMap((name) =>
        (titles[name] ?? []).map((title, n) => ({
          id: `${name.toLowerCase()}-${n + 1}`,
          title,
          columnId: `col-${name.toLowerCase()}`,
          moveSeq: 1,
          createdAt: T,
          updatedAt: T
        }))
      ),
      runs: []
    }
    storage.seed('board', data)
  }
}
