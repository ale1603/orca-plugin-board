import assert from 'node:assert/strict'
import type { Page } from 'playwright-core'
import type { Fixture } from './checks'
import {
  commandsSent,
  focusedCardId,
  grab,
  liveText,
  middleOf,
  move,
  moveTo,
  overlay,
  settled
} from './drag-helpers'
import { card, cardTitles, column, notices, titlesByColumn, waitForBoard } from './page-helpers'
import { readOnlyReply, seedBoard } from './seed'

// What has the focus: a card's id, or the label of a control.
const focused = (page: Page) =>
  page.evaluate(() => {
    const element = document.activeElement
    return element instanceof HTMLElement
      ? (element.dataset.cardId ?? element.getAttribute('aria-label'))
      : null
  })

export const keyboardFixture: Fixture = {
  name: 'Keyboard drag and roving focus',
  async run({ check, open }) {
    const scenario = await open({ width: 1100, setUp: seedBoard })
    const { page } = scenario
    await waitForBoard(page)

    await check('each column with cards is one Tab stop, in column order', async () => {
      await page.locator('body').click({ position: { x: 1, y: 1 } })
      const stops: unknown[] = []
      for (let n = 0; n < 14; n += 1) {
        await page.keyboard.press('Tab')
        stops.push(await focused(page))
      }
      assert.deepEqual(stops, [
        'Search cards',
        'Import issues',
        'Todo column actions',
        'card-notes',
        'Add card to Todo',
        'Doing column actions',
        'card-dates',
        'Add card to Doing',
        'Review column actions',
        'card-search',
        'Add card to Review',
        'Done column actions',
        'Add card to Done',
        'Add column'
      ])
    })
    await check('arrows, Home and End move the focus between cards and columns', async () => {
      await card(page, 'Write the release notes').focus()
      const path: unknown[] = []
      for (const key of [
        'ArrowDown',
        'ArrowDown',
        'ArrowRight',
        'ArrowRight',
        'ArrowRight',
        'Home',
        'End',
        'ArrowLeft',
        'ArrowUp'
      ]) {
        await page.keyboard.press(key)
        path.push(await focusedCardId(page))
      }
      assert.deepEqual(path, [
        'card-login',
        'card-shortcuts',
        'card-memory',
        'card-storage',
        // Done has no cards: the focus stays.
        'card-storage',
        'card-search',
        'card-flags',
        'card-memory',
        'card-onboarding'
      ])
    })
    await check('a column keeps the card last focused in it as its Tab stop', async () =>
      assert.deepEqual(
        await page
          .locator('.card[tabindex="0"]')
          .evaluateAll((cards) =>
            cards.map((entry) => (entry instanceof HTMLElement ? entry.dataset.cardId : ''))
          ),
        ['card-shortcuts', 'card-onboarding', 'card-flags']
      )
    )
    await check('cards say they can be dragged, and how', async () => {
      const first = card(page, 'Write the release notes')
      assert.equal(await first.getAttribute('aria-roledescription'), 'draggable card')
      const id = (await first.getAttribute('aria-describedby')) ?? ''
      assert.match((await page.locator(`[id="${id}"]`).textContent()) ?? '', /press Space/)
    })

    await card(page, 'Fix flaky login test').focus()
    await page.keyboard.press('Space')
    await check('Space picks the card up and says where it is', async () => {
      assert.equal(
        await liveText(page),
        'Picked up Fix flaky login test. Column Todo, position 2 of 5.'
      )
      assert.equal(await page.locator('.card.is-lifted').count(), 1)
      assert.equal(await overlay(page).count(), 0)
    })
    await page.keyboard.press('ArrowRight')
    await check(
      'ArrowRight carries it to the next column at the same position, the focus with it',
      async () => {
        assert.equal(await liveText(page), 'Column Doing, position 2 of 4.')
        assert.equal(await focusedCardId(page), 'card-login')
        assert.equal((await cardTitles(page, 'Doing'))[1], 'Fix flaky login test')
      }
    )
    await page.keyboard.press('ArrowRight')
    await page.keyboard.press('ArrowDown')
    await check('ArrowDown moves it one place down and says so', async () =>
      assert.equal(await liveText(page), 'Column Review, position 3 of 5.')
    )
    await scenario.shot('drag-keyboard-light-1100')
    await scenario.setTheme('dark')
    await scenario.shot('drag-keyboard-dark-1100')
    await scenario.setTheme('light')
    await page.keyboard.press('Space')
    await settled(page)
    await check('Space drops it: stored there, said, and the focus stays on the card', async () => {
      assert.equal(
        await liveText(page),
        'Dropped Fix flaky login test. Column Review, position 3 of 5.'
      )
      assert.equal(titlesByColumn(scenario.board()).Review?.[2], 'Fix flaky login test')
      assert.deepEqual(commandsSent(scenario), [move('card-login', 'col-review', 2)])
      assert.equal(await focusedCardId(page), 'card-login')
    })

    await page.keyboard.press('Space')
    await page.keyboard.press('ArrowLeft')
    await page.keyboard.press('Escape')
    await check('Escape puts the card back, says so and leaves the focus on it', async () => {
      assert.equal(
        await liveText(page),
        'Move cancelled. Fix flaky login test is back. Column Review, position 3 of 5.'
      )
      assert.equal(await focusedCardId(page), 'card-login')
      assert.equal((await cardTitles(page, 'Review'))[2], 'Fix flaky login test')
      assert.equal(await page.locator('.card.is-lifted').count(), 0)
    })

    await page.keyboard.press('Space')
    await page.keyboard.press('ArrowRight')
    await page.keyboard.press('Tab')
    await check('moving the focus away mid-drag puts the card back where it was', async () => {
      assert.equal(await page.locator('.card.is-lifted').count(), 0)
      assert.equal((await cardTitles(page, 'Review'))[2], 'Fix flaky login test')
      assert.notEqual(await focusedCardId(page), 'card-login')
      assert.equal(commandsSent(scenario).length, 1)
    })
  }
}

export const readOnlyDragFixture: Fixture = {
  name: 'No drag on a read-only board',
  async run({ check, open }) {
    const scenario = await open({ width: 1100, setUp: seedBoard }, (opening) => {
      opening.reply('board.load', readOnlyReply())
    })
    const { page } = scenario
    await waitForBoard(page)
    await check(
      'the read-only banner explains it and cards are not offered as draggable',
      async () => {
        await notices(page).getByText('Read-only: changes are turned off.').waitFor()
        const first = card(page, 'Write the release notes')
        assert.equal(await first.getAttribute('aria-roledescription'), null)
        assert.equal(await first.evaluate((element) => getComputedStyle(element).cursor), 'default')
      }
    )
    await card(page, 'Write the release notes').focus()
    await page.keyboard.press('Space')
    await check('Space on a card says the board is read-only and picks nothing up', async () => {
      assert.equal(await liveText(page), 'The board is read-only, so cards cannot be moved.')
      assert.equal(await page.locator('.card.is-lifted').count(), 0)
    })
    await grab(page, card(page, 'Write the release notes'))
    await moveTo(page, await middleOf(column(page, 'Done')))
    await check('the pointer picks nothing up either', async () => {
      assert.equal(await overlay(page).count(), 0)
      await page.mouse.up()
      assert.equal(commandsSent(scenario).length, 0)
    })
  }
}
