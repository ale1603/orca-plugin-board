import assert from 'node:assert/strict'
import { readOnlyReply, seedBoard } from './seed'
import type { Fixture } from './checks'
import { dragTo, grab, middleOf, moveTo, settled } from './drag-helpers'
import {
  columnPicker,
  descriptionField,
  drawer,
  drawerButton,
  openCard,
  shown,
  titleField
} from './drawer-helpers'
import { until } from './edit-helpers'
import { card, cardTitles, toast, waitForBoard } from './page-helpers'

const NOTES = 'Write the release notes'
const LOGIN = 'Fix flaky login test'

export const drawerPointerFixture: Fixture = {
  name: 'Card drawer and pointer drags',
  async run({ check, open }) {
    const scenario = await open({ width: 1100, setUp: seedBoard })
    const { page } = scenario
    await waitForBoard(page)

    const notes = card(page, NOTES)
    const start = await middleOf(notes)
    await grab(page, notes)
    await moveTo(page, { x: start.x + 40, y: start.y + 40 })
    await moveTo(page, start)
    await page.mouse.up()
    await settled(page)
    await check('a drag that comes back to where it began does not open the drawer', async () =>
      assert.equal(await drawer(page).count(), 0)
    )
    await dragTo(
      page,
      card(page, LOGIN),
      await middleOf(card(page, 'Draft the onboarding checklist'))
    )
    await settled(page)
    await check('a drag to another column moves the card and opens nothing', async () => {
      assert.equal(await drawer(page).count(), 0)
      assert.ok((await cardTitles(page, 'Doing')).includes(LOGIN))
    })
    await openCard(page, NOTES)
    await dragTo(
      page,
      card(page, NOTES),
      await middleOf(card(page, 'Draft the onboarding checklist'))
    )
    await settled(page)
    await check('the open card can be dragged; its drawer follows its column', async () =>
      until('Doing', async () => (await shown(page)).column === 'Doing')
    )
    await card(page, NOTES)
      .getByRole('button', { name: `Actions for ${NOTES}` })
      .click()
    await check(
      'the card menu still opens from its button, without the drawer taking it',
      async () => {
        await page.getByRole('menu').waitFor()
        assert.deepEqual(await page.getByRole('menu').getByRole('menuitem').allTextContents(), [
          'Rename',
          'Delete card…'
        ])
      }
    )
    await page.keyboard.press('Escape')
  }
}

export const drawerReadOnlyFixture: Fixture = {
  name: 'Card drawer on a read-only board',
  async run({ check, open }) {
    const scenario = await open(
      {
        width: 700,
        setUp: ({ storage, host }) => {
          seedBoard({ storage, host })
          storage.seed('desc:card-dates', { text: 'Use the **new** locale API.' })
        }
      },
      (opening) => {
        opening.reply('board.load', readOnlyReply())
      }
    )
    const { page } = scenario
    await waitForBoard(page)
    await openCard(page, 'Migrate the date helpers to the new locale API')
    await check('nothing in it can change the card', async () => {
      assert.equal(await titleField(page).getAttribute('readonly'), '')
      assert.equal(await columnPicker(page).getAttribute('aria-disabled'), 'true')
      await drawer(page).getByRole('article', { name: 'Description preview' }).waitFor()
      await drawerButton(page, 'Write').click()
      assert.equal(await descriptionField(page).getAttribute('readonly'), '')
      assert.equal(await drawer(page).locator('.run-row button:not(.run-open)').count(), 0)
      // Showing the agent in Orca changes nothing on the board, so a read-only board has it.
      assert.equal(await drawer(page).locator('.run-open').count(), 1)
      await drawer(page).getByText('Code review').waitFor()
    })
    await columnPicker(page).click({ force: true })
    await check('the column picker says why it is off and opens nothing', async () => {
      await toast(page).getByText('The board is read-only: changes are turned off.').waitFor()
      assert.equal(await page.getByRole('menu').count(), 0)
    })
    await descriptionField(page).press('End')
    await page.keyboard.type('more')
    await titleField(page).press('End')
    await page.keyboard.type('more')
    await page.keyboard.press('Enter')
    await check('typing changes nothing and sends nothing', async () => {
      assert.equal(await descriptionField(page).inputValue(), 'Use the **new** locale API.')
      assert.equal(
        scenario.requests.filter(
          (entry) => entry.name === 'board.command' || entry.name === 'board.description.set'
        ).length,
        0
      )
    })
    await scenario.shot('drawer-read-only-light-700')
  }
}
