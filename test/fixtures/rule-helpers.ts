import type { Locator, Page } from 'playwright-core'
import type { FakeHost } from '../fake-host'
import type { Theme } from './tokens'
import { columnMenuButton, dialog, focusedName, menuItem } from './edit-helpers'

// The rules dialog as a person finds it: by role and label.

export const THEMES: Theme[] = ['light', 'dark']
export const WIDTHS = [320, 700, 1100]

export const field = (page: Page, label: string): Locator =>
  dialog(page).getByLabel(label, { exact: true })

export const dialogButton = (page: Page, name: string): Locator =>
  dialog(page).getByRole('button', { name, exact: true })

export const ruleSwitch = (page: Page, name: string): Locator =>
  dialog(page).getByRole('switch', { name, exact: true })

export const dialogTitle = (page: Page): Promise<string | null> =>
  dialog(page).getByRole('heading').textContent()

// The text under a field: what is wrong with it, or its hint.
export const fieldNote = (page: Page, label: string): Promise<string | null> =>
  field(page, label).evaluate((element) => {
    const id = element.getAttribute('aria-describedby')
    return id ? (document.getElementById(id)?.textContent ?? null) : null
  })

// As focusedName, but a text area or a list says its label, not its text.
export async function focusedLabel(page: Page): Promise<string | null> {
  const label = await page.evaluate(() => {
    const element = document.activeElement
    return element instanceof HTMLTextAreaElement || element instanceof HTMLSelectElement
      ? (element.labels?.[0]?.textContent ?? null)
      : null
  })
  return label ?? focusedName(page)
}

export const status = (page: Page): Locator => dialog(page).getByRole('status')

export const ruleNames = (page: Page): Promise<string[]> =>
  dialog(page).locator('.rule-name').allTextContents()

export async function openRules(page: Page, columnName: string): Promise<void> {
  await columnMenuButton(page, columnName).click()
  await menuItem(page, 'Rules…').click()
  await dialog(page).waitFor()
}

// Orca lists these agents in the focused workspace. An agent with no terminal keeps `ws-main`'s
// runs from being ended by the worker's check of live runs (it cannot tell them apart).
export function seedAgents(host: FakeHost): void {
  host.setAgents('', [
    { terminalId: 'term-90', agent: 'codex', state: 'working' },
    { terminalId: 'term-91', agent: 'claude', state: 'waiting' }
  ])
  host.setAgents('ws-main', [{ terminalId: null, agent: 'claude', state: 'working' }])
}
