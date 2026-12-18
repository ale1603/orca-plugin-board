import assert from 'node:assert/strict'
import type { Fixture } from './checks'
import { commandsSent, liveText } from './drag-helpers'
import {
  descriptionField,
  drawer,
  drawerButton,
  focusInDrawer,
  openCard,
  pickColumn,
  saves,
  shown,
  stored,
  titleField
} from './drawer-helpers'
import { answered, dialog, focusedName, stopClock, until } from './edit-helpers'
import { card, cardTitles, pageScrollsX, toast, waitForBoard } from './page-helpers'
import { THEMES, WIDTHS } from './rule-helpers'
import { seedBoard } from './seed'

const NOTES = 'Write the release notes'
const LOGIN = 'Fix flaky login test'

export const drawerFixture: Fixture = {
  name: 'Card drawer: open, rename, move, close',
  async run({ check, open }) {
    const scenario = await open({ width: 1100, setUp: seedBoard })
    const { page } = scenario
    await waitForBoard(page)

    await openCard(page, NOTES)
    await check('a click on a card opens its drawer, which takes the focus', async () => {
      assert.deepEqual(await shown(page), { name: NOTES, title: NOTES, column: 'Todo' })
      assert.equal(await focusInDrawer(page), 'drawer')
      assert.equal(await drawer(page).getAttribute('role'), 'dialog')
    })

    await titleField(page).fill('Write the release notes for 2.0')
    await card(page, LOGIN).click()
    await check(
      'a click on another card shows that card, with nothing of the first one',
      async () => {
        await until('the other card', async () => (await shown(page)).name === LOGIN)
        assert.deepEqual(await shown(page), { name: LOGIN, title: LOGIN, column: 'Todo' })
        assert.equal(await focusInDrawer(page), 'drawer')
      }
    )
    await check('leaving the first title renamed that card (a blur commits)', async () => {
      await answered(page)
      assert.deepEqual(commandsSent(scenario), [
        { type: 'card.rename', cardId: 'card-notes', title: 'Write the release notes for 2.0' }
      ])
    })

    await titleField(page).click()
    await titleField(page).fill('  Fix the   flaky login test  ')
    await page.keyboard.press('Enter')
    await answered(page)
    await check('Enter renames the card, tidied, and the board shows the new title', async () => {
      assert.deepEqual(commandsSent(scenario).at(-1), {
        type: 'card.rename',
        cardId: 'card-login',
        title: 'Fix the flaky login test'
      })
      assert.equal((await cardTitles(page, 'Todo'))[1], 'Fix the flaky login test')
      assert.equal(await titleField(page).inputValue(), 'Fix the flaky login test')
    })

    await titleField(page).fill('Something else entirely')
    await page.keyboard.press('Escape')
    await check('Escape puts the title back, sends nothing, and keeps the drawer', async () => {
      assert.equal(await titleField(page).inputValue(), 'Fix the flaky login test')
      assert.equal(commandsSent(scenario).length, 2)
      assert.equal(await drawer(page).count(), 1)
    })

    await titleField(page).fill('x'.repeat(301))
    await page.keyboard.press('Enter')
    await check('a title over the limit stays in the field, marked, and says why', async () => {
      await toast(page).getByText('The card title is too long (at most 300 characters).').waitFor()
      assert.equal(await titleField(page).getAttribute('aria-invalid'), 'true')
      assert.equal((await titleField(page).inputValue()).length, 301)
      assert.equal(commandsSent(scenario).length, 2)
    })
    await page.keyboard.press('Escape')

    await pickColumn(page, 'Review')
    await answered(page)
    await check(
      'the column picker moves the card to the end of the column, as a drag would',
      async () => {
        assert.deepEqual(commandsSent(scenario).at(-1), {
          type: 'card.move',
          cardId: 'card-login',
          toColumnId: 'col-review',
          toIndex: 4
        })
        assert.equal((await cardTitles(page, 'Review')).at(-1), 'Fix the flaky login test')
        assert.equal((await shown(page)).column, 'Review')
      }
    )
    await check('and the rules of that column queue runs for it', async () => {
      await until('runs for the card', () =>
        scenario.board().runs.some((run) => run.cardId === 'card-login')
      )
      const ruleIds = scenario
        .board()
        .runs.filter((run) => run.cardId === 'card-login')
        .map((run) => run.ruleId)
        .sort()
      assert.deepEqual(ruleIds, ['rule-code-review', 'rule-security'])
    })

    await drawerButton(page, 'Close card').focus()
    await page.keyboard.press('Shift+Tab')
    await check('Shift+Tab before the first control goes round to the last', async () => {
      assert.equal(await focusInDrawer(page), 'Column: Review')
      await page.keyboard.press('Shift+Tab')
      const last = await focusInDrawer(page)
      assert.ok(
        last !== null && last !== 'Column: Review',
        `the focus stayed in the drawer: ${last}`
      )
      await page.keyboard.press('Tab')
      assert.equal(await focusInDrawer(page), 'Column: Review')
    })

    for (const theme of THEMES) {
      await scenario.setTheme(theme)
      for (const width of WIDTHS) {
        await scenario.resize(width)
        await scenario.shot(`drawer-${theme}-${width}`)
        await check(`${theme} ${width}px: the drawer fits inside the panel`, async () => {
          assert.equal(await pageScrollsX(page), false)
          const box = await drawer(page).boundingBox()
          assert.ok(
            box && box.x >= 0 && Math.round(box.x + box.width) <= width,
            JSON.stringify(box)
          )
        })
      }
    }
    await scenario.setTheme('light')
    await scenario.resize(1100)

    await page.keyboard.press('Escape')
    await check('Escape closes the drawer and gives the focus back to the card', async () => {
      assert.equal(await drawer(page).count(), 0)
      await until('the focus', async () => (await focusedName(page)) === 'card-login')
    })
  }
}

export const drawerKeysFixture: Fixture = {
  name: 'Card drawer by keyboard alone, without breaking drags, F2 or Delete',
  async run({ check, open }) {
    const scenario = await open({ width: 320, theme: 'dark', setUp: seedBoard, clock: true })
    const { page } = scenario
    await waitForBoard(page)

    await card(page, NOTES).focus()
    await page.keyboard.press('Enter')
    await check('Enter on a focused card opens its drawer', async () => {
      await drawer(page).waitFor()
      assert.equal((await shown(page)).name, NOTES)
      assert.equal(await focusInDrawer(page), 'drawer')
    })
    await page.keyboard.press('Tab')
    await page.keyboard.press('Tab')
    await page.keyboard.press('Tab')
    await check('Tab goes through the column, Close, then the title', async () =>
      assert.equal(await focusInDrawer(page), 'Card title')
    )
    await page.keyboard.press('End')
    await page.keyboard.type(' for 2.0')
    await page.keyboard.press('Enter')
    await answered(page)
    await check('typing and Enter rename the card', async () =>
      assert.deepEqual(commandsSent(scenario).at(-1), {
        type: 'card.rename',
        cardId: 'card-notes',
        title: 'Write the release notes for 2.0'
      })
    )
    await page.keyboard.press('Shift+Tab')
    await page.keyboard.press('Shift+Tab')
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('ArrowDown')
    await check('the arrows in the column picker move nothing until Enter', async () => {
      assert.equal(await focusedName(page), 'Review')
      assert.equal(commandsSent(scenario).length, 1)
    })
    await page.keyboard.press('ArrowUp')
    await page.keyboard.press('Enter')
    await answered(page)
    await check('Enter moves the card once, and the focus is back on the picker', async () => {
      assert.deepEqual(commandsSent(scenario).slice(1), [
        { type: 'card.move', cardId: 'card-notes', toColumnId: 'col-doing', toIndex: 3 }
      ])
      assert.equal((await shown(page)).column, 'Doing')
      assert.equal(await focusInDrawer(page), 'Column: Doing')
    })
    await page.keyboard.press('Tab')
    await page.keyboard.press('Tab')
    await page.keyboard.press('Tab')
    await page.keyboard.press('Tab')
    await page.keyboard.press('Tab')
    await check('Tab reaches the description, which opens ready to type', async () => {
      await descriptionField(page).waitFor()
      assert.equal(await focusInDrawer(page), 'Description')
    })
    // With the page's timers stopped, only the drawer closing can send the text.
    const restart = await stopClock(page)
    await page.keyboard.type('Collect the merged changes.')
    await page.keyboard.press('Escape')
    await check('what was typed is sent as the drawer closes, not after the pause', async () => {
      await until('the send', () => saves(scenario).length > 0)
      await until('stored', () => stored(scenario, 'card-notes') === 'Collect the merged changes.')
    })
    await restart()
    await check(
      'Escape in the description closes the drawer; the focus is on the card',
      async () => {
        assert.equal(await drawer(page).count(), 0)
        await until('the focus', async () => (await focusedName(page)) === 'card-notes')
      }
    )

    await page.keyboard.press('Space')
    await check('Space still picks the card up', async () =>
      until('picked up', async () => ((await liveText(page)) ?? '').startsWith('Picked up'))
    )
    await page.keyboard.press('Escape')
    await check('and Escape puts it back, with no drawer', async () => {
      await until('cancelled', async () =>
        ((await liveText(page)) ?? '').startsWith('Move cancelled')
      )
      assert.equal(await drawer(page).count(), 0)
    })
    await page.keyboard.press('F2')
    await check('F2 still renames in place', async () =>
      assert.equal(await focusedName(page), 'Card title')
    )
    await page.keyboard.press('Escape')
    // The focus goes back to the card on the next frame.
    await until('the focus', async () => (await focusedName(page)) === 'card-notes')
    await page.keyboard.press('Delete')
    await check('Delete still asks first', async () =>
      dialog(page).getByRole('heading', { name: 'Delete the card?' }).waitFor()
    )
    await page.keyboard.press('Escape')
  }
}
