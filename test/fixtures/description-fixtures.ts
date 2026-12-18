import assert from 'node:assert/strict'
import type { Page } from 'playwright-core'
import { SAVE_DELAY_MS } from '../../src/panel/description-saver'
import { LIMITS } from '../../src/shared/limits'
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
  stored,
  titleField
} from './drawer-helpers'
import { answered, dialog, focusedName, stopClock, until } from './edit-helpers'
import type { Scenario } from './harness'
import { card, toast, waitForBoard } from './page-helpers'
import { seedBoard } from './seed'

const NOTES = 'Write the release notes'
const LOGIN = 'Fix flaky login test'
const LOGIN_TEXT = 'It fails one run in ten on the build machines.'

const savesOf = (scenario: Scenario, cardId: string) =>
  saves(scenario).filter((save) => save.cardId === cardId)

// Waits until the page has sent `count` description saves.
const sent = (scenario: Scenario, count: number): Promise<void> =>
  until(`${count} saves`, () => saves(scenario).length >= count)

// One input event: typed key by key, a slow machine could pause past the save delay mid-word
// and send a save of a prefix.
async function typeInto(page: Page, text: string): Promise<void> {
  await descriptionField(page).press('End')
  await page.keyboard.insertText(text)
}

export const descriptionFixture: Fixture = {
  name: 'Description: autosave, switch card mid-save, close during a failed save',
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

    await openCard(page, NOTES)
    await check('a card without notes opens ready to type, with nothing said yet', async () => {
      assert.equal(await descriptionField(page).inputValue(), '')
      assert.equal(await saveState(page), '')
      assert.equal(await drawer(page).locator('.save-state').getAttribute('role'), 'status')
    })
    await descriptionField(page).click()
    // The page's timers stand still while typing, so the pause is the one the panel waits.
    let restart = await stopClock(page)
    await page.keyboard.type('Collect the merged changes.')
    await page.clock.runFor(SAVE_DELAY_MS - 1)
    await check('typing says nothing and sends nothing before the pause', async () => {
      assert.equal(await saveState(page), '')
      assert.equal(saves(scenario).length, 0)
    })
    await page.clock.runFor(1)
    await restart()
    await check('after a pause the text is saved once, and the line says Saved', async () => {
      await until('saved', async () => (await saveState(page)) === 'Saved')
      assert.deepEqual(
        saves(scenario).map((save) => save.text),
        ['Collect the merged changes.']
      )
      assert.equal(stored(scenario, 'card-notes'), 'Collect the merged changes.')
    })

    // Switching card while a save is on its way, and more typed meanwhile.
    const first = scenario.hold('board.description.set')
    await typeInto(page, ' Group them')
    await sent(scenario, 2)
    await typeInto(page, ' by area.')
    await check('while a save is on its way the line says Saving…', async () =>
      assert.equal(await saveState(page), 'Saving…')
    )
    await card(page, LOGIN).click()
    await check('switching card mid-save shows only the other card’s text', async () => {
      await until(
        'the other card',
        async () => (await drawer(page).getAttribute('aria-label')) === LOGIN
      )
      await preview(page).getByText(LOGIN_TEXT).waitFor()
      assert.equal(await drawer(page).getByText('Collect the merged').count(), 0)
    })
    const second = scenario.hold('board.description.set')
    first.release()
    await sent(scenario, 3)
    await openCard(page, NOTES)
    await check('reopening while the newest text is on its way waits for it', async () => {
      await drawer(page).getByText('Loading the description…').waitFor()
      second.release()
      await preview(page).getByText('Collect the merged changes. Group them by area.').waitFor()
      assert.equal(
        stored(scenario, 'card-notes'),
        'Collect the merged changes. Group them by area.'
      )
      assert.deepEqual(
        savesOf(scenario, 'card-notes').map((save) => save.text),
        [
          'Collect the merged changes.',
          'Collect the merged changes. Group them',
          'Collect the merged changes. Group them by area.'
        ]
      )
    })

    // A save that fails, then the drawer closed.
    const failing = scenario.fail('board.description.set', 'timeout', 'Timed out.')
    await drawerButton(page, 'Write').click()
    await typeInto(page, ' Draft.')
    await check('a failed save says so, keeps the text and offers Retry', async () => {
      await until('failed', async () => (await saveState(page)) === 'Could not save')
      await toast(page)
        .getByText('The description was not saved. The board did not answer in time.')
        .waitFor()
      assert.match(await descriptionField(page).inputValue(), /Draft\.$/)
      await drawerButton(page, 'Retry').waitFor()
    })
    const attempts = saves(scenario).length
    await page.keyboard.press('Escape')
    await page.waitForTimeout(1200)
    await check('closing the drawer does not send the failed text again', async () => {
      assert.equal(await drawer(page).count(), 0)
      assert.equal(saves(scenario).length, attempts)
    })
    await openCard(page, NOTES)
    await check(
      'reopening shows the text that was not saved, still marked, sending nothing',
      async () => {
        await preview(page).getByText('Group them by area. Draft.').waitFor()
        assert.equal(await saveState(page), 'Could not save')
        await page.waitForTimeout(1200)
        assert.equal(saves(scenario).length, attempts)
      }
    )
    failing.stop()
    await drawerButton(page, 'Retry').click()
    await check('Retry stores it', async () => {
      await until('saved', async () => (await saveState(page)) === 'Saved')
      assert.equal(
        stored(scenario, 'card-notes'),
        'Collect the merged changes. Group them by area. Draft.'
      )
    })

    // Over the limit.
    await drawerButton(page, 'Write').click()
    const before = saves(scenario).length
    const tooLong = `The description was not saved. The description is too long (at most ${LIMITS.description} characters).`
    restart = await stopClock(page)
    await descriptionField(page).fill('y'.repeat(LIMITS.description + 1))
    await page.clock.runFor(SAVE_DELAY_MS * 3)
    await check(
      'a text over the limit shows the count in red and waits: no send and no message on a pause',
      async () => {
        const count = drawer(page).locator('.char-count')
        assert.equal(await count.textContent(), `${LIMITS.description + 1}/${LIMITS.description}`)
        assert.match((await count.getAttribute('class')) ?? '', /is-over/)
        assert.equal(await descriptionField(page).getAttribute('aria-invalid'), 'true')
        assert.equal(await saveState(page), '')
        assert.equal(await toast(page).getByText(tooLong).count(), 0)
        assert.equal(saves(scenario).length, before)
      }
    )
    await restart()
    await titleField(page).focus()
    await check('leaving the field tries it once, refused here with the reason', async () => {
      await until('failed', async () => (await saveState(page)) === 'Could not save')
      await toast(page).getByText(tooLong).waitFor()
      assert.equal(saves(scenario).length, before)
    })
    await descriptionField(page).press('End')
    await page.keyboard.press('Backspace')
    await check('one character fewer is saved', async () => {
      await until('saved', async () => (await saveState(page)) === 'Saved')
      assert.equal(stored(scenario, 'card-notes')?.length, LIMITS.description)
    })
    await scenario.shot('description-limit-light-700')
  }
}

// `pagehide` is the panel's best effort only: Orca may close a page without notice, and what a
// closing page sends may never reach the worker. The reload checks assume Orca relays a request
// sent during `pagehide`, as the fixture shim does (frame-shim.ts); Orca's source suggests it
// does not, so the saves that count are made while the page lives.
export const descriptionLeaveFixture: Fixture = {
  name: 'Description: the best effort on pagehide (assumes Orca relays what a closing page sends)',
  async run({ check, open }) {
    const scenario = await open({ width: 700, theme: 'dark', setUp: seedBoard, clock: true })
    const { page } = scenario
    await waitForBoard(page)

    await openCard(page, NOTES)
    await descriptionField(page).click()
    // With the page's timers stopped, only `pagehide` can send the text.
    const restart = await stopClock(page)
    await page.keyboard.type('Typed just before the panel was hidden.')
    await page.evaluate(() => window.dispatchEvent(new Event('pagehide')))
    await check('pagehide sends the text at once, not after the pause', async () => {
      await sent(scenario, 1)
      assert.equal(saves(scenario)[0]?.text, 'Typed just before the panel was hidden.')
    })
    await restart()
    await until('saved', async () => (await saveState(page)) === 'Saved')
    const before = saves(scenario)

    await typeInto(page, ' And this.')
    // As Orca does when the panel is hidden: the page closes (a real pagehide), and loads again.
    await page.reload()
    await waitForBoard(page)
    await check(
      'text typed right before the page closed reached the board (assumed relay)',
      async () =>
        until(
          'stored',
          () =>
            stored(scenario, 'card-notes') === 'Typed just before the panel was hidden. And this.'
        )
    )
    await openCard(page, NOTES)
    await check('the reloaded page shows it', async () =>
      preview(page).getByText('Typed just before the panel was hidden. And this.').waitFor()
    )
    const afterReload = saves(scenario).length
    await drawerButton(page, 'Write').click()
    await typeInto(page, ' Third.')
    await check(
      'the reloaded page’s first save is kept, though its count starts again',
      async () => {
        await until('saved', async () => (await saveState(page)) === 'Saved')
        const last = saves(scenario).at(-1)
        assert.equal(saves(scenario).length, afterReload + 1)
        assert.ok(last && last.session !== before[0]?.session, 'a new session')
        assert.ok(
          last && last.seq <= Math.max(...before.map((save) => save.seq)),
          `seq ${last?.seq} counts again from the start`
        )
        assert.equal(
          stored(scenario, 'card-notes'),
          'Typed just before the panel was hidden. And this. Third.'
        )
      }
    )

    // Text that could not be saved, then its card deleted.
    const failing = scenario.fail('board.description.set', 'timeout', 'Timed out.')
    await typeInto(page, ' Fourth.')
    await until('failed', async () => (await saveState(page)) === 'Could not save')
    failing.stop()
    await page.keyboard.press('Escape')
    await until('the focus', async () => (await focusedName(page)) === 'card-notes')
    await page.keyboard.press('Delete')
    await dialog(page).getByRole('button', { name: 'Delete card' }).click()
    await answered(page)
    const beforeLeaving = saves(scenario).length
    await page.evaluate(() => window.dispatchEvent(new Event('pagehide')))
    await page.waitForTimeout(300)
    await check('the text of a deleted card is not sent when the page goes', async () =>
      assert.equal(saves(scenario).length, beforeLeaving)
    )
  }
}
