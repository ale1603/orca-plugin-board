import assert from 'node:assert/strict'
import type { Page } from 'playwright-core'
import type { Fixture } from './checks'
import { commandsSent } from './drag-helpers'
import { answered, dialog, focusedName, menu, menuItem, until } from './edit-helpers'
import { card, cardTitles, titlesByColumn, toast, waitForBoard } from './page-helpers'
import { seedBoard } from './seed'

const cardMenuButton = (page: Page, title: string) =>
  card(page, title).getByRole('button', { name: `Actions for ${title}` })

export const cardEditFixture: Fixture = {
  name: 'Rename and delete cards',
  async run({ check, open }) {
    const scenario = await open({ width: 1100, setUp: seedBoard })
    const { page } = scenario
    await waitForBoard(page)

    const notes = card(page, 'Write the release notes')
    await notes.hover()
    await check('a card shows its menu button on hover, out of the Tab order', async () => {
      const button = cardMenuButton(page, 'Write the release notes')
      await until(
        'it to show',
        async () => (await button.evaluate((element) => getComputedStyle(element).opacity)) === '1'
      )
      assert.equal(await button.getAttribute('tabindex'), '-1')
      const other = cardMenuButton(page, 'Fix flaky login test')
      assert.equal(await other.evaluate((element) => getComputedStyle(element).opacity), '0')
    })
    await cardMenuButton(page, 'Write the release notes').click()
    await check('the card menu offers Rename and Delete card', async () =>
      assert.deepEqual(await menu(page).getByRole('menuitem').allTextContents(), [
        'Rename',
        'Delete card…'
      ])
    )
    await scenario.shot('card-menu-light-1100')
    await menuItem(page, 'Rename').click()
    const field = page.getByRole('textbox', { name: 'Card title' })
    await check('Rename edits the title in place', async () =>
      assert.equal(await field.inputValue(), 'Write the release notes')
    )
    await page.keyboard.type('Write the release notes for 2.0')
    await page.keyboard.press('Enter')
    await answered(page)
    await check('Enter renames the card and the focus goes back to it', async () => {
      assert.equal(titlesByColumn(scenario.board()).Todo?.[0], 'Write the release notes for 2.0')
      assert.deepEqual(commandsSent(scenario), [
        { type: 'card.rename', cardId: 'card-notes', title: 'Write the release notes for 2.0' }
      ])
      await until('the focus', async () => (await focusedName(page)) === 'card-notes')
    })

    await page.keyboard.press('F2')
    await check('F2 on a focused card edits its title', async () =>
      assert.equal(await focusedName(page), 'Card title')
    )
    await page.keyboard.type('Never mind')
    await page.keyboard.press('Escape')
    await check(
      'Escape puts the title back, sends nothing, and the focus is on the card',
      async () => {
        assert.equal((await cardTitles(page, 'Todo'))[0], 'Write the release notes for 2.0')
        assert.equal(commandsSent(scenario).length, 1)
        await until('the focus', async () => (await focusedName(page)) === 'card-notes')
      }
    )

    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Delete')
    await check('Delete on a focused card asks first, Cancel focused', async () => {
      await dialog(page).getByRole('heading', { name: 'Delete the card?' }).waitFor()
      await dialog(page).getByText('Fix flaky login test').waitFor()
      assert.equal(await focusedName(page), 'Cancel')
    })
    await scenario.shot('delete-card-light-1100')
    await scenario.setTheme('dark')
    await scenario.shot('delete-card-dark-1100')
    await scenario.setTheme('light')
    await page.keyboard.press('Enter')
    await check('Cancel sends nothing and gives the focus back to the card', async () => {
      assert.equal(await dialog(page).count(), 0)
      assert.equal(commandsSent(scenario).length, 1)
      assert.equal(await focusedName(page), 'card-login')
    })
    await page.keyboard.press('Delete')
    await dialog(page).getByRole('button', { name: 'Delete card' }).click()
    await answered(page)
    await check('deleting it removes it and the focus goes to the next card', async () => {
      assert.equal(await card(page, 'Fix flaky login test').count(), 0)
      assert.equal(
        (titlesByColumn(scenario.board()).Todo ?? []).includes('Fix flaky login test'),
        false
      )
      await until('the focus', async () => (await focusedName(page)) === 'card-shortcuts')
    })

    await card(page, 'Clean up unused feature flags').focus()
    await page.keyboard.press('Shift+F10')
    await check("Shift+F10 opens the focused card's menu", async () =>
      assert.equal(await focusedName(page), 'Rename')
    )
    await page.keyboard.press('End')
    await page.keyboard.press('Enter')
    await dialog(page).getByRole('button', { name: 'Delete card' }).click()
    await answered(page)
    await check("deleting a column's last card moves the focus to the one before", async () => {
      assert.equal(
        (titlesByColumn(scenario.board()).Review ?? []).at(-1),
        'Document the plugin storage limits'
      )
      await until('the focus', async () => (await focusedName(page)) === 'card-storage')
    })

    await card(page, 'Handle empty states in the export dialog').focus()
    await page.keyboard.press('Delete')
    await check('the dialog says what goes with the card, its queued run too', async () => {
      await dialog(page).getByText('Its description and run history go with it.').waitFor()
      await dialog(page).getByText('Its queued run is dropped.').waitFor()
    })
    await page.keyboard.press('Escape')
    await check('Escape closes the dialog', async () => {
      assert.equal(await dialog(page).count(), 0)
      assert.deepEqual(
        commandsSent(scenario).map((command) =>
          typeof command === 'object' && command ? Reflect.get(command, 'type') : ''
        ),
        ['card.rename', 'card.delete', 'card.delete']
      )
    })

    await card(page, 'Speed up the search index rebuild').focus()
    await page.keyboard.press('Delete')
    await dialog(page).getByRole('button', { name: 'Delete card' }).click()
    await answered(page)
    await check(
      'a card with a run in progress is kept, the reason shown, the focus on it',
      async () => {
        await toast(page)
          .getByText('This card has a run in progress. Dismiss it under Runs in the card first.')
          .waitFor()
        assert.equal(await card(page, 'Speed up the search index rebuild').count(), 1)
        assert.equal(
          (titlesByColumn(scenario.board()).Review ?? []).includes(
            'Speed up the search index rebuild'
          ),
          true
        )
        await until('the focus', async () => (await focusedName(page)) === 'card-search')
      }
    )
  }
}
