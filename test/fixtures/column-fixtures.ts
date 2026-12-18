import assert from 'node:assert/strict'
import type { Page } from 'playwright-core'
import type { Fixture } from './checks'
import { commandsSent } from './drag-helpers'
import {
  answered,
  columnMenuButton,
  columnNames,
  focusedName,
  inView,
  menu,
  menuItem,
  until
} from './edit-helpers'
import { column, toast, waitForBoard } from './page-helpers'
import { seedBoard } from './seed'

const headings = (page: Page) => page.getByRole('heading', { level: 2 }).allTextContents()

export const columnsFixture: Fixture = {
  name: 'Add, rename and move columns',
  async run({ check, open }) {
    const scenario = await open({ width: 1100, setUp: seedBoard })
    const { page } = scenario
    await waitForBoard(page)

    const addColumn = page.getByRole('button', { name: 'Add column', exact: true })
    await addColumn.click()
    await page.keyboard.type('Blocked')
    await page.keyboard.press('Enter')
    await answered(page)
    await check(
      'the ghost column adds a column at the end, and the focus goes back to it',
      async () => {
        assert.deepEqual(columnNames(scenario.board()), [
          'Todo',
          'Doing',
          'Review',
          'Done',
          'Blocked'
        ])
        await column(page, 'Blocked').waitFor()
        await until(
          'the focus on Add column',
          async () => (await focusedName(page)) === 'Add column'
        )
      }
    )
    await addColumn.click()
    await page.keyboard.type('Never mind')
    await page.keyboard.press('Escape')
    await check('Escape cancels a new column', async () => {
      assert.equal(commandsSent(scenario).length, 1)
      assert.equal(await page.getByRole('textbox', { name: 'New column name' }).count(), 0)
    })

    await columnMenuButton(page, 'Todo').click()
    await check('the column menu lists its actions, the first one focused', async () => {
      assert.deepEqual(await menu(page).getByRole('menuitem').allTextContents(), [
        'Rename',
        'Move leftIt is the first column.',
        'Move right',
        'Rules…',
        'Delete column…'
      ])
      assert.equal(await menuItem(page, 'Move left').getAttribute('aria-disabled'), 'true')
      assert.equal(await focusedName(page), 'Rename')
      await inView(page, menu(page))
    })
    await scenario.shot('column-menu-light-1100')
    await scenario.setTheme('dark')
    await scenario.shot('column-menu-dark-1100')
    await scenario.setTheme('light')
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('End')
    await check('arrow keys and End move through the menu, the disabled item included', async () =>
      assert.equal(await focusedName(page), 'Delete column…')
    )
    await page.keyboard.press('ArrowDown')
    await check('the arrow keys wrap around', async () =>
      assert.equal(await focusedName(page), 'Rename')
    )
    await page.keyboard.press('Escape')
    await check('Escape closes the menu and gives the focus back to its button', async () => {
      assert.equal(await menu(page).count(), 0)
      assert.equal(await focusedName(page), 'Todo column actions')
    })
    await page.keyboard.press('ArrowDown')
    await check('ArrowDown on the button opens the menu', () => menu(page).waitFor())
    await page.locator('body').click({ position: { x: 600, y: 4 } })
    await check('a press outside closes the menu', async () =>
      assert.equal(await menu(page).count(), 0)
    )

    await columnMenuButton(page, 'Todo').click()
    await menuItem(page, 'Rename').click()
    const name = page.getByRole('textbox', { name: 'Column name' })
    await check('Rename edits the name in place, all of it selected', async () => {
      assert.equal(await name.inputValue(), 'Todo')
      assert.equal(
        await name.evaluate((element) =>
          element instanceof HTMLInputElement
            ? (element.selectionEnd ?? 0) - (element.selectionStart ?? 0)
            : -1
        ),
        4
      )
    })
    await page.keyboard.type('Up next')
    await page.keyboard.press('Enter')
    await answered(page)
    await check('Enter renames it and the focus goes back to its menu button', async () => {
      assert.deepEqual(columnNames(scenario.board()).slice(0, 1), ['Up next'])
      assert.equal((await headings(page))[0], 'Up next')
      await until(
        'the focus back',
        async () => (await focusedName(page)) === 'Up next column actions'
      )
    })
    await columnMenuButton(page, 'Doing').click()
    await menuItem(page, 'Rename').click()
    await page.keyboard.type('Something else')
    await page.keyboard.press('Escape')
    await check('Escape puts the old name back and sends nothing', async () => {
      assert.equal((await headings(page))[1], 'Doing')
      assert.equal(commandsSent(scenario).length, 2)
      await until(
        'the focus back',
        async () => (await focusedName(page)) === 'Doing column actions'
      )
    })
    await columnMenuButton(page, 'Doing').click()
    await menuItem(page, 'Rename').click()
    await page.keyboard.type('In progress')
    await page.locator('body').click({ position: { x: 600, y: 4 } })
    await answered(page)
    await check('leaving the field renames it when the name changed', () =>
      assert.equal(columnNames(scenario.board())[1], 'In progress')
    )
    await columnMenuButton(page, 'Review').click()
    await menuItem(page, 'Rename').click()
    await page.keyboard.type('Done')
    await page.keyboard.press('Enter')
    await answered(page)
    await check(
      "a name the worker refuses stays in the field, with the worker's reason",
      async () => {
        await toast(page).getByText('A column with that name already exists.').waitFor()
        assert.equal(await name.inputValue(), 'Done')
        assert.equal(columnNames(scenario.board())[2], 'Review')
      }
    )
    await page.keyboard.press('Escape')

    await columnMenuButton(page, 'Up next').click()
    await menuItem(page, 'Move right').click()
    await answered(page)
    await check(
      'Move right swaps it with the next column, and the focus stays on its button',
      async () => {
        assert.deepEqual(columnNames(scenario.board()).slice(0, 2), ['In progress', 'Up next'])
        assert.deepEqual((await headings(page)).slice(0, 2), ['In progress', 'Up next'])
        await until(
          'the focus back',
          async () => (await focusedName(page)) === 'Up next column actions'
        )
      }
    )
    await page.keyboard.press('Enter')
    await menuItem(page, 'Move left').click()
    await answered(page)
    await check('Move left moves it back', () =>
      assert.deepEqual(columnNames(scenario.board()).slice(0, 2), ['Up next', 'In progress'])
    )
    await columnMenuButton(page, 'Blocked').click()
    await check('Move right is off for the last column', async () =>
      assert.equal(await menuItem(page, 'Move right').getAttribute('aria-disabled'), 'true')
    )
    await menuItem(page, 'Move right').click({ force: true })
    await check('…and pressing it does nothing', async () => {
      assert.equal(await menu(page).count(), 1)
      assert.equal(scenario.board().columns.at(-1)?.name, 'Blocked')
    })
    await page.keyboard.press('Escape')
    await check('the column commands sent were exactly these', () =>
      assert.deepEqual(
        commandsSent(scenario).map((command) =>
          typeof command === 'object' && command ? Reflect.get(command, 'type') : ''
        ),
        [
          'column.add',
          'column.rename',
          'column.rename',
          'column.rename',
          'column.move',
          'column.move'
        ]
      )
    )
  }
}
