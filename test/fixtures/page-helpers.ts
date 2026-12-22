import type { Locator, Page } from 'playwright-core'
import type { BoardData } from '../../src/shared/types'

// Locators by role and name, the way a person using a screen reader finds things.

export const columnsList = (page: Page, name = 'Columns'): Locator =>
  page.getByRole('list', { name })

export const column = (page: Page, name: string): Locator =>
  columnsList(page).getByRole('listitem', { name, exact: true })

export const cardTitles = (page: Page, columnName: string): Promise<string[]> =>
  column(page, columnName).locator('.card-title').allTextContents()

export const card = (page: Page, title: string): Locator =>
  page.locator('.card').filter({ has: page.locator('.card-title', { hasText: title }) })

export const notices = (page: Page): Locator => page.getByRole('region', { name: 'Notices' })

// The message at the foot of the panel (a refusal, for one).
export const toast = (page: Page): Locator => page.getByRole('region', { name: 'Messages' })

// The titles of each column's cards in the worker's board, in display order.
export function titlesByColumn(board: BoardData): Record<string, string[]> {
  return Object.fromEntries(
    board.columns.map((entry) => [
      entry.name,
      board.cards.filter((item) => item.columnId === entry.id).map((item) => item.title)
    ])
  )
}

export const waitForBoard = (page: Page, listName?: string): Promise<void> =>
  columnsList(page, listName).waitFor({ state: 'visible', timeout: 10_000 })

// True when the element's content is wider than the element (it would scroll or overflow).
export const overflowsX = (locator: Locator): Promise<boolean> =>
  locator.evaluate((element) => element.scrollWidth > element.clientWidth + 1)

export const pageScrollsX = (page: Page): Promise<boolean> =>
  page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1
  )
