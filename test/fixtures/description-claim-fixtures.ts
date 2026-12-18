import assert from 'node:assert/strict'
import type { Fixture } from './checks'
import {
  descriptionField,
  drawer,
  drawerButton,
  openCard,
  preview,
  saves,
  saveState,
  seedDescriptions,
  stored
} from './drawer-helpers'
import { stopClock, until } from './edit-helpers'
import { card, waitForBoard } from './page-helpers'
import { seedBoard } from './seed'

const NOTES = 'Write the release notes'
const LOGIN = 'Fix flaky login test'
const LOGIN_TEXT = 'It fails one run in ten on the build machines.'

// The session claim: only the editor on screen for a card puts text into it. An editor the
// person switched away from may still have a read under way; when it lands, it must change
// nothing. (In this panel the drawer is keyed by card, so a superseded editor is always gone:
// its late read cannot reach the screen whether or not the claim is checked.)
export const descriptionClaimFixture: Fixture = {
  name: 'Description: an editor switched away from never writes into the card',
  async run({ check, open }) {
    const scenario = await open({
      width: 700,
      clock: true,
      setUp: (world) => {
        seedBoard(world)
        seedDescriptions({ 'card-login': LOGIN_TEXT })(world)
      }
    })
    const { page } = scenario
    await waitForBoard(page)

    const late = scenario.hold('board.description.get')
    await card(page, LOGIN).click()
    await drawer(page).waitFor()
    await card(page, NOTES).click()
    await until(
      'the other card',
      async () => (await drawer(page).getAttribute('aria-label')) === NOTES
    )
    await descriptionField(page).click()
    await page.keyboard.type('Collect the merged changes.')
    await openCard(page, LOGIN)
    await preview(page).getByText(LOGIN_TEXT).waitFor()
    await drawerButton(page, 'Write').click()
    await descriptionField(page).press('End')
    const restart = await stopClock(page)
    await page.keyboard.type(' Seen on Windows only.')
    // The first editor's read answers now, with the text stored before this was typed.
    late.release()
    await check('the read of an editor switched away from changes nothing on screen', async () => {
      await page.waitForTimeout(300)
      assert.equal(await descriptionField(page).inputValue(), `${LOGIN_TEXT} Seen on Windows only.`)
      assert.equal(await saveState(page), '')
    })
    await restart()
    await check('each card holds only the text typed in its own editor', async () => {
      await until('saved', async () => (await saveState(page)) === 'Saved')
      assert.equal(stored(scenario, 'card-login'), `${LOGIN_TEXT} Seen on Windows only.`)
      assert.equal(stored(scenario, 'card-notes'), 'Collect the merged changes.')
      for (const save of saves(scenario)) {
        const own = save.cardId === 'card-login' ? LOGIN_TEXT : 'Collect the merged changes.'
        assert.ok(save.text.startsWith(own), `${save.cardId}: ${save.text}`)
      }
    })
  }
}
