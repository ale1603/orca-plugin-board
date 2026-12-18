import type { Locator, Page } from 'playwright-core'
import type { FakeStorage } from '../fake-storage'
import type { Scenario } from './harness'
import { card } from './page-helpers'

// The card drawer as a person finds it, and the descriptions the worker stored.

export const drawer = (page: Page): Locator => page.locator('[data-drawer]')

export const titleField = (page: Page): Locator =>
  drawer(page).getByRole('textbox', { name: 'Card title', exact: true })

export const descriptionField = (page: Page): Locator =>
  drawer(page).getByRole('textbox', { name: 'Description', exact: true })

// The menu button that moves the card; its name says the card's column.
export const columnPicker = (page: Page): Locator =>
  drawer(page).getByRole('button', { name: /^Column: / })

// Moves the open card with the column picker, as a person does with the pointer.
export async function pickColumn(page: Page, name: string): Promise<void> {
  await columnPicker(page).click()
  await page.getByRole('menu').getByRole('menuitem', { name, exact: true }).click()
}

export const preview = (page: Page): Locator =>
  drawer(page).getByRole('article', { name: 'Description preview' })

export const drawerButton = (page: Page, name: string): Locator =>
  drawer(page).getByRole('button', { name, exact: true })

// The polite line that says how the description's save stands.
export const saveState = (page: Page): Promise<string | null> =>
  drawer(page).locator('.save-state').textContent()

// What the drawer shows for the card open in it.
export const shown = async (page: Page) => ({
  name: await drawer(page).getAttribute('aria-label'),
  title: await titleField(page).inputValue(),
  column: await columnPicker(page).textContent()
})

export async function openCard(page: Page, title: string): Promise<void> {
  await card(page, title).click()
  await drawer(page).waitFor()
}

// The description the worker stored for the card, or undefined when it has none.
export function stored(scenario: Scenario, cardId: string): string | undefined {
  const value = scenario.storage.values.get(`desc:${cardId}`)
  const text: unknown = typeof value === 'object' && value ? Reflect.get(value, 'text') : undefined
  return typeof text === 'string' ? text : undefined
}

// Every description save the page sent, in order.
export const saves = (
  scenario: Scenario
): { cardId: string; text: string; session: string; seq: number }[] =>
  scenario.requests
    .filter((entry) => entry.name === 'board.description.set')
    .map(({ input }) => ({
      cardId: String(Reflect.get(Object(input), 'cardId')),
      text: String(Reflect.get(Object(input), 'text')),
      session: String(Reflect.get(Object(input), 'session')),
      seq: Number(Reflect.get(Object(input), 'seq'))
    }))

export const seedDescriptions =
  (texts: Record<string, string>) =>
  ({ storage }: { storage: FakeStorage }): void => {
    for (const [cardId, text] of Object.entries(texts)) {
      storage.seed(`desc:${cardId}`, { text })
    }
  }

// The drawer's element that has the focus: its label or text, or `drawer` for the drawer itself.
export const focusInDrawer = (page: Page): Promise<string | null> =>
  page.evaluate(() => {
    const element = document.activeElement
    if (!(element instanceof HTMLElement) || !element.closest('[data-drawer]')) {
      return null
    }
    const labelledBy = document.getElementById(element.getAttribute('aria-labelledby') ?? '')
    return element.hasAttribute('data-drawer')
      ? 'drawer'
      : (element.getAttribute('aria-label') ??
          labelledBy?.textContent ??
          element.textContent?.trim() ??
          null)
  })
