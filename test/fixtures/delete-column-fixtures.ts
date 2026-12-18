import assert from 'node:assert/strict'
import type { Fixture } from './checks'
import { commandsSent } from './drag-helpers'
import {
  answered,
  columnMenuButton,
  columnNames,
  dialog,
  focusedName,
  manyColumns,
  menu,
  menuItem,
  until
} from './edit-helpers'
import { cardTitles, titlesByColumn, toast, waitForBoard } from './page-helpers'
import { seedBoard } from './seed'

export const deleteColumnFixture: Fixture = {
  name: 'Delete columns',
  async run({ check, open }) {
    const scenario = await open({ width: 1100, setUp: seedBoard })
    const { page } = scenario
    await waitForBoard(page)
    const doingCards = titlesByColumn(scenario.board()).Doing ?? []

    await columnMenuButton(page, 'Doing').click()
    await menuItem(page, 'Delete column…').click()
    await check('deleting a column with cards asks what becomes of them', async () => {
      await dialog(page).getByRole('heading', { name: 'Delete the column “Doing”?' }).waitFor()
      assert.equal(
        await dialog(page).getByRole('radio', { name: 'Move the 3 cards to' }).isChecked(),
        true
      )
      assert.equal(await dialog(page).getByRole('combobox').inputValue(), 'col-todo')
      assert.equal(await focusedName(page), 'Move the 3 cards to')
    })
    await scenario.shot('delete-column-light-1100')
    await scenario.setTheme('dark')
    await scenario.shot('delete-column-dark-1100')
    await scenario.setTheme('light')
    await check('Tab stays inside the dialog', async () => {
      const seen: (string | null)[] = []
      for (let n = 0; n < 5; n += 1) {
        await page.keyboard.press('Tab')
        seen.push(await focusedName(page))
      }
      assert.deepEqual(seen, [
        'Column to move the cards to',
        'Cancel',
        'Delete column',
        'Move the 3 cards to',
        'Column to move the cards to'
      ])
    })
    await dialog(page).getByRole('combobox').selectOption('col-done')
    await dialog(page).getByRole('button', { name: 'Delete column' }).click()
    await answered(page)
    await check('its cards move to the column picked, after the cards already there', async () => {
      assert.deepEqual(columnNames(scenario.board()), ['Todo', 'Review', 'Done'])
      assert.deepEqual(titlesByColumn(scenario.board()).Done, doingCards)
      assert.deepEqual(await cardTitles(page, 'Done'), doingCards)
      assert.deepEqual(commandsSent(scenario), [
        { type: 'column.delete', columnId: 'col-doing', moveCardsTo: 'col-done' }
      ])
    })
    await check('the focus goes to the next column', () =>
      until('the focus', async () => (await focusedName(page)) === 'Review column actions')
    )

    await columnMenuButton(page, 'Review').click()
    await menuItem(page, 'Delete column…').click()
    await check(
      "the dialog says the column's rules go and their queued runs are dropped",
      async () => {
        await dialog(page).getByText('Its 2 rules go with it.').waitFor()
        await dialog(page).getByText('1 queued run is dropped.').waitFor()
      }
    )
    await dialog(page).getByRole('radio', { name: 'Delete the 4 cards too' }).check()
    await check('the column picker is off once the cards are to be deleted', async () =>
      assert.equal(await dialog(page).getByRole('combobox').isDisabled(), true)
    )
    await dialog(page).getByRole('button', { name: 'Delete column' }).click()
    await answered(page)
    await check(
      'with a run in progress on one of them, the delete is refused and says why',
      async () => {
        await toast(page)
          .getByText(
            '“Speed up the search index rebuild” has a run in progress. Dismiss it under Runs in that card first, or move the cards to another column.'
          )
          .waitFor()
        assert.deepEqual(columnNames(scenario.board()), ['Todo', 'Review', 'Done'])
        assert.equal((await cardTitles(page, 'Review')).length, 4)
        await until(
          'the focus back',
          async () => (await focusedName(page)) === 'Review column actions'
        )
      }
    )

    await columnMenuButton(page, 'Done').click()
    await menuItem(page, 'Delete column…').click()
    await dialog(page).getByRole('radio', { name: 'Delete the 3 cards too' }).check()
    await dialog(page).getByRole('button', { name: 'Delete column' }).click()
    await answered(page)
    await check('…and with "Delete the cards too" they are gone with it', () => {
      const board = scenario.board()
      assert.deepEqual(columnNames(board), ['Todo', 'Review'])
      assert.equal(
        board.cards.some((entry) => entry.columnId === 'col-done'),
        false
      )
    })

    await page.getByRole('button', { name: 'Add column', exact: true }).click()
    await page.keyboard.type('Parking lot')
    await page.keyboard.press('Enter')
    await answered(page)
    await columnMenuButton(page, 'Parking lot').click()
    await menuItem(page, 'Delete column…').click()
    await check('an empty column asks a plain question, Cancel focused', async () => {
      await dialog(page).getByText('It has no cards.').waitFor()
      assert.equal(await dialog(page).getByRole('radio').count(), 0)
      assert.equal(await focusedName(page), 'Cancel')
    })
    await page.keyboard.press('Escape')
    await check('Escape closes it, sends nothing and gives the focus back', async () => {
      assert.equal(await dialog(page).count(), 0)
      assert.equal(columnNames(scenario.board()).at(-1), 'Parking lot')
      await until(
        'the focus back',
        async () => (await focusedName(page)) === 'Parking lot column actions'
      )
    })
    await page.keyboard.press('Enter')
    await menuItem(page, 'Delete column…').click()
    await dialog(page).getByRole('button', { name: 'Delete column' }).click()
    await answered(page)
    await check('the last column deleted moves the focus to the one before', async () => {
      assert.deepEqual(columnNames(scenario.board()), ['Todo', 'Review'])
      await until('the focus', async () => (await focusedName(page)) === 'Review column actions')
    })
  }
}

export const columnLimitsFixture: Fixture = {
  name: 'Column limits',
  async run({ check, open }) {
    const full = await open({ width: 700, setUp: manyColumns(50) })
    await waitForBoard(full.page)
    await full.page.getByRole('button', { name: 'Add column', exact: true }).click()
    await full.page.keyboard.type('Column 51')
    await full.page.keyboard.press('Enter')
    await answered(full.page)
    await check("a 51st column: the worker's refusal shows and the name stays", async () => {
      await toast(full.page).getByText('The board is full (at most 50 columns).').waitFor()
      assert.equal(
        await full.page.getByRole('textbox', { name: 'New column name' }).inputValue(),
        'Column 51'
      )
      assert.equal(full.board().columns.length, 50)
    })

    const single = await open({ width: 320, reducedMotion: 'reduce', setUp: manyColumns(1) })
    await waitForBoard(single.page)
    await columnMenuButton(single.page, 'Column 1').click()
    await check('the only column cannot be deleted, and the menu says why', async () => {
      const item = menuItem(single.page, 'Delete column…')
      assert.equal(await item.getAttribute('aria-disabled'), 'true')
      await menu(single.page).getByText('A board keeps at least one column.').waitFor()
      await item.click({ force: true })
      assert.equal(await dialog(single.page).count(), 0)
    })
    await check('with reduced motion the menu appears without its animation', async () =>
      assert.ok(
        (await menu(single.page).evaluate((element) =>
          parseFloat(getComputedStyle(element).animationDuration)
        )) < 0.001
      )
    )
  }
}
