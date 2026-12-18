import assert from 'node:assert/strict'
import type { Fixture } from './checks'
import { commandsSent, plainBoard } from './drag-helpers'
import {
  answered,
  columnMenuButton,
  dialog,
  inView,
  menu,
  menuItem,
  quickAddButton,
  quickAddField
} from './edit-helpers'
import {
  card,
  cardTitles,
  column,
  pageScrollsX,
  titlesByColumn,
  toast,
  waitForBoard
} from './page-helpers'
import { readOnlyReply, seedBoard } from './seed'

const READ_ONLY = 'The board is read-only: changes are turned off.'

export const toastFixture: Fixture = {
  name: 'Messages',
  async run({ check, open }) {
    const scenario = await open({ width: 700, theme: 'dark', setUp: seedBoard })
    const { page } = scenario
    await waitForBoard(page)
    const refusal = 'A column with that name already exists.'

    await check('the message region is polite and there before anything is said', async () => {
      assert.equal(await toast(page).getAttribute('aria-live'), 'polite')
      assert.equal(await toast(page).locator('.toast').count(), 0)
    })
    await columnMenuButton(page, 'Review').click()
    await menuItem(page, 'Rename').click()
    await page.keyboard.type('Done')
    await page.keyboard.press('Enter')
    await answered(page)
    await toast(page).getByText(refusal).waitFor()
    await page.keyboard.press('Escape')
    await toast(page).locator('.toast').hover()
    await page.waitForTimeout(6_500)
    await check('a message stays while the pointer is on it', () =>
      toast(page).getByText(refusal).waitFor({ timeout: 100 })
    )
    await page.mouse.move(10, 300)
    await check('…and goes by itself a few seconds after the pointer leaves', () =>
      toast(page).locator('.toast').waitFor({ state: 'detached', timeout: 8_000 })
    )

    await quickAddButton(page, 'Doing').click()
    await quickAddField(page, 'Doing').fill('x'.repeat(301))
    await page.keyboard.press('Enter')
    await page.keyboard.press('Escape')
    await columnMenuButton(page, 'Review').click()
    await menuItem(page, 'Rename').click()
    await page.keyboard.type('todo')
    await page.keyboard.press('Enter')
    await answered(page)
    await check('one message at a time: the newest replaces the one before', async () => {
      assert.equal(await toast(page).locator('.toast').count(), 1)
      assert.equal(await toast(page).locator('.toast-text').textContent(), refusal)
    })
    await page.keyboard.press('Escape')
    await scenario.shot('toast-dark-700-refusal')
    await toast(page).getByRole('button', { name: 'Dismiss message' }).click()
    await check('the close button dismisses it at once', async () =>
      assert.equal(await toast(page).locator('.toast').count(), 0)
    )
  }
}

export const readOnlyControlsFixture: Fixture = {
  name: 'Read-only controls',
  async run({ check, open }) {
    const scenario = await open({ width: 320, theme: 'dark', setUp: seedBoard }, (opening) => {
      opening.reply('board.load', readOnlyReply())
    })
    const { page } = scenario
    await waitForBoard(page)

    await check('every control that changes the board is marked off and explains why', async () => {
      for (const name of ['Add card to Todo', 'Todo column actions', 'Add column']) {
        const button = page.getByRole('button', { name, exact: true })
        assert.equal(await button.getAttribute('aria-disabled'), 'true', name)
        assert.equal(await button.getAttribute('title'), READ_ONLY, name)
      }
      assert.equal(await page.locator('.card-menu').count(), 0)
    })
    await quickAddButton(page, 'Todo').click({ force: true })
    await check('"Add card" says the board is read-only instead of opening', async () => {
      await toast(page).getByText(READ_ONLY).waitFor()
      assert.equal(await quickAddField(page, 'Todo').count(), 0)
    })
    await columnMenuButton(page, 'Todo').click({ force: true })
    await page.getByRole('button', { name: 'Add column', exact: true }).click({ force: true })
    await check('neither the column menu nor the ghost column opens', async () => {
      assert.equal(await menu(page).count(), 0)
      assert.equal(await page.getByRole('textbox', { name: 'New column name' }).count(), 0)
    })
    await card(page, 'Write the release notes').focus()
    await page.keyboard.press('F2')
    await page.keyboard.press('Delete')
    await page.keyboard.press('n')
    await check('F2, Delete and N do nothing but say why', async () => {
      assert.equal(await page.getByRole('textbox').count(), 0)
      assert.equal(await dialog(page).count(), 0)
      await toast(page).getByText(READ_ONLY).waitFor()
    })
    await scenario.shot('read-only-controls-dark-320')
    await page.getByRole('searchbox', { name: 'Search cards' }).fill('flaky')
    await check('searching still works, and nothing was sent', async () => {
      assert.deepEqual(await cardTitles(page, 'Todo'), ['Fix flaky login test'])
      assert.equal(commandsSent(scenario).length, 0)
    })
  }
}

export const narrowFixture: Fixture = {
  name: 'Menus and dialogs at 320px',
  async run({ check, open }) {
    const scenario = await open({ width: 320, theme: 'dark', setUp: seedBoard })
    const { page } = scenario
    await waitForBoard(page)

    await columnMenuButton(page, 'Done').click()
    await check("the last column's menu fits inside the panel", () => inView(page, menu(page)))
    await scenario.shot('column-menu-dark-320')
    await page.keyboard.press('Escape')
    await card(page, 'Bump the test runner').hover()
    await card(page, 'Bump the test runner').getByRole('button').click()
    await check("a card's menu fits too", () => inView(page, menu(page)))
    await menuItem(page, 'Delete card…').click()
    await check('the delete dialog fits and clamps a long title to three lines', async () => {
      await inView(page, dialog(page))
      const quote = dialog(page).locator('.dialog-quote > span')
      assert.ok(await quote.evaluate((element) => element.scrollHeight > element.clientHeight))
      assert.equal(await pageScrollsX(page), false)
    })
    await scenario.shot('delete-card-dark-320')
    await page.keyboard.press('Escape')
    await columnMenuButton(page, 'Todo').click()
    await menuItem(page, 'Delete column…').click()
    await check('the delete column dialog fits, its column picker too', async () => {
      await inView(page, dialog(page))
      await inView(page, dialog(page).getByRole('combobox'))
    })
    await scenario.setTheme('light')
    await scenario.shot('delete-column-light-320')
    await page.keyboard.press('Escape')
    await quickAddButton(page, 'Todo').click()
    await quickAddField(page, 'Todo').fill('x'.repeat(301))
    await page.keyboard.press('Enter')
    await check('a message fits at the foot of the panel', () =>
      inView(page, toast(page).locator('.toast'))
    )
    await scenario.shot('toast-light-320')
  }
}

const LONG = `Untangle ${'the release checklist and every step that depends on it '.repeat(5)}today`
const ARABIC = 'اكتب ملاحظات الإصدار للنسخة الجديدة'
const MARKUP = '<img src=x onerror=alert(1)> & <b>bold</b>'

export const hostileNamesFixture: Fixture = {
  name: 'Hostile names and titles',
  async run({ check, open }) {
    const scenario = await open({
      width: 320,
      setUp: ({ storage }) => plainBoard({ Todo: [LONG, ARABIC] })(storage)
    })
    const { page } = scenario
    await waitForBoard(page)

    await quickAddButton(page, 'Todo').click()
    await page.keyboard.type(MARKUP)
    await page.keyboard.press('Enter')
    await page.keyboard.type('🚀 Ship the 👩‍💻 release')
    await page.keyboard.press('Enter')
    await answered(page)
    await check('markup and emoji are stored and shown as the text typed', async () => {
      assert.deepEqual((titlesByColumn(scenario.board()).Todo ?? []).slice(2), [
        MARKUP,
        '🚀 Ship the 👩‍💻 release'
      ])
      assert.equal(await page.locator('.card-title img, .card-title b').count(), 0)
      assert.equal((await cardTitles(page, 'Todo'))[2], MARKUP)
    })
    await page.keyboard.press('Escape')

    await columnMenuButton(page, 'Todo').click()
    await menuItem(page, 'Rename').click()
    await page.keyboard.type(`${MARKUP} ${'w'.repeat(40)}`)
    await check('a column name over 80 characters shows the counter over the limit', async () =>
      assert.equal(await column(page, 'Todo').locator('.char-count.is-over').count(), 1)
    )
    await page.keyboard.press('Enter')
    await check('…and is not sent', async () => {
      await toast(page).getByText('The column name is too long (at most 80 characters).').waitFor()
      assert.equal(commandsSent(scenario).length, 2)
    })
    await page.keyboard.press('Escape')

    await card(page, 'Untangle').focus()
    await page.keyboard.press('F2')
    const field = page.getByRole('textbox', { name: 'Card title' })
    await check('a long title edited in place wraps inside the card', async () => {
      const box = await field.boundingBox()
      assert.ok(box && box.height > 60, `the field wraps (${box?.height}px)`)
      assert.equal(await pageScrollsX(page), false)
    })
    await scenario.shot('rename-card-light-320-long')
    await page.keyboard.press('Escape')

    await card(page, ARABIC).focus()
    await page.keyboard.press('Delete')
    await check('a right-to-left title reads from the right in the dialog', async () =>
      assert.equal(await dialog(page).locator('.dialog-quote').getAttribute('dir'), 'auto')
    )
    await page.keyboard.press('Escape')
  }
}
