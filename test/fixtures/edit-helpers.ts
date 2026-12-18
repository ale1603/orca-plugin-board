import assert from 'node:assert/strict'
import type { Locator, Page } from 'playwright-core'
import type { BoardData } from '../../src/shared/types'
import type { FakeStorage } from '../fake-storage'
import { commandsSent } from './drag-helpers'
import type { Scenario } from './harness'

// Adding, renaming and deleting as a person does it, and what to read back afterwards.

export const quickAddButton = (page: Page, columnName: string): Locator =>
  page.getByRole('button', { name: `Add card to ${columnName}`, exact: true })

export const quickAddField = (page: Page, columnName: string): Locator =>
  page.getByRole('textbox', { name: `New card in ${columnName}`, exact: true })

export const columnMenuButton = (page: Page, columnName: string): Locator =>
  page.getByRole('button', { name: `${columnName} column actions`, exact: true })

export const menu = (page: Page): Locator => page.getByRole('menu')
export const menuItem = (page: Page, name: string): Locator =>
  menu(page).getByRole('menuitem', { name, exact: true })
export const dialog = (page: Page): Locator => page.getByRole('dialog')

// The focused element: a card's id, else its label, else its own text without hints.
export const focusedName = (page: Page): Promise<string | null> =>
  page.evaluate(() => {
    const element = document.activeElement
    if (!(element instanceof HTMLElement) || element === document.body) {
      return null
    }
    const label = element instanceof HTMLInputElement ? element.labels?.[0] : undefined
    const own = element.querySelector('.menu-label') ?? label ?? element
    return (
      element.dataset.cardId ??
      element.getAttribute('aria-label') ??
      own.textContent?.trim() ??
      null
    )
  })

// Waits until `ok` holds, checking every 20 ms, for up to 5 s.
export async function until(what: string, ok: () => boolean | Promise<boolean>): Promise<void> {
  const deadline = Date.now() + 5_000
  while (!(await ok())) {
    if (Date.now() > deadline) {
      throw new Error(`timed out waiting for ${what}`)
    }
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
}

// Stops the page's timers and animation frames (a scenario opened with `clock: true`) until the
// function it returns starts them again: "sent at once, not after the save pause" then does not
// depend on the machine's speed. Pausing a moment ahead of the page's time, which runs on while
// this is asked, fires what was due by then.
export async function stopClock(page: Page): Promise<() => Promise<void>> {
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1_000)
  return () => page.clock.resume()
}

// No change waiting for the worker.
export const answered = (page: Page): Promise<void> =>
  page.locator('.board.is-ready').waitFor({ timeout: 5_000 })

export const commandTypes = (scenario: Scenario): string[] =>
  commandsSent(scenario).map((command) =>
    typeof command === 'object' && command ? String(Reflect.get(command, 'type')) : ''
  )

export const columnNames = (board: BoardData): string[] => board.columns.map((entry) => entry.name)

// The element is inside the viewport, all of it.
export async function inView(page: Page, locator: Locator): Promise<void> {
  const box = await locator.boundingBox()
  const size = page.viewportSize()
  assert.ok(box && size, 'the element is on screen')
  assert.ok(
    box.x >= 0 &&
      box.y >= 0 &&
      box.x + box.width <= size.width &&
      box.y + box.height <= size.height,
    `${JSON.stringify(box)} fits ${JSON.stringify(size)}`
  )
}

// `count` columns named "Column 1"... with no cards.
export const manyColumns =
  (count: number) =>
  ({ storage }: { storage: FakeStorage }): void =>
    void storage.seed('board', {
      version: 1,
      revision: 1,
      columns: Array.from({ length: count }, (_, n) => ({
        id: `col-${n + 1}`,
        name: `Column ${n + 1}`,
        rules: []
      })),
      cards: [],
      runs: []
    } satisfies BoardData)
