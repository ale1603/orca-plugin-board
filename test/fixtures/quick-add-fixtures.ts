import assert from 'node:assert/strict'
import type { Fixture } from './checks'
import { commandsSent, plainBoard } from './drag-helpers'
import {
  answered,
  commandTypes,
  dialog,
  focusedName,
  menu,
  columnMenuButton,
  quickAddButton,
  quickAddField,
  inView,
  until
} from './edit-helpers'
import { card, cardTitles, column, titlesByColumn, toast, waitForBoard } from './page-helpers'
import { seedBoard } from './seed'

const todoTail = (titles: Record<string, string[]>, count: number): string[] =>
  (titles.Todo ?? []).slice(-count)

export const quickAddFixture: Fixture = {
  name: 'Quick add',
  async run({ check, open }) {
    const scenario = await open({ width: 700, setUp: seedBoard })
    const { page } = scenario
    await waitForBoard(page)
    const field = quickAddField(page, 'Todo')

    await quickAddButton(page, 'Todo').click()
    await check(
      '"Add card" opens a labelled field at the foot of the column, focused',
      async () => {
        assert.equal(await focusedName(page), 'New card in Todo')
        assert.equal(await column(page, 'Todo').locator('.quick-add-field').count(), 1)
      }
    )
    await scenario.shot('quick-add-light-700')
    await page.keyboard.type('Ship the beta')
    await page.keyboard.press('Enter')
    await answered(page)
    await check(
      'Enter adds the card at the end and keeps the field open, empty, focused',
      async () => {
        assert.deepEqual(todoTail(titlesByColumn(scenario.board()), 1), ['Ship the beta'])
        assert.equal((await cardTitles(page, 'Todo')).at(-1), 'Ship the beta')
        assert.equal(await field.inputValue(), '')
        assert.equal(await focusedName(page), 'New card in Todo')
      }
    )

    await page.keyboard.type('Plan the retro')
    await page.keyboard.press('Enter')
    await page.keyboard.type('Book the room')
    await page.keyboard.press('Enter')
    await answered(page)
    await check('three quick Enters add three cards in the order typed, once each', async () => {
      const titles = ['Ship the beta', 'Plan the retro', 'Book the room']
      assert.deepEqual(todoTail(titlesByColumn(scenario.board()), 3), titles)
      assert.deepEqual((await cardTitles(page, 'Todo')).slice(-3), titles)
      assert.deepEqual(commandsSent(scenario), [
        { type: 'card.add', columnId: 'col-todo', title: 'Ship the beta' },
        { type: 'card.add', columnId: 'col-todo', title: 'Plan the retro' },
        { type: 'card.add', columnId: 'col-todo', title: 'Book the room' }
      ])
      assert.equal(await focusedName(page), 'New card in Todo')
    })

    await page.keyboard.type('Thrown away')
    await page.keyboard.press('Escape')
    await check(
      'Escape closes the field, drops its text and gives the focus to the button',
      async () => {
        await quickAddButton(page, 'Todo').waitFor()
        await until(
          'the focus on the button',
          async () => (await focusedName(page)) === 'Add card to Todo'
        )
        assert.equal(commandsSent(scenario).length, 3)
      }
    )

    await quickAddButton(page, 'Todo').click()
    await page.keyboard.type('  Write   the changelog ')
    await column(page, 'Doing').locator('h2').click()
    await answered(page)
    await check('leaving the field with text adds the card (cleaned) and closes it', async () => {
      assert.deepEqual(todoTail(titlesByColumn(scenario.board()), 1), ['Write the changelog'])
      assert.equal(await field.count(), 0)
    })

    await quickAddButton(page, 'Todo').click()
    await column(page, 'Doing').locator('h2').click()
    await check('leaving it empty just closes it', async () => {
      assert.equal(await field.count(), 0)
      assert.equal(commandsSent(scenario).length, 4)
    })

    await quickAddButton(page, 'Doing').click()
    const doing = quickAddField(page, 'Doing')
    await doing.fill('x'.repeat(270))
    await check('near the limit a counter shows how many characters are left', async () => {
      const count = column(page, 'Doing').locator('.char-count')
      assert.equal(await count.textContent(), '270/300')
      assert.equal(await doing.getAttribute('aria-invalid'), null)
    })
    await doing.fill('x'.repeat(301))
    await page.keyboard.press('Enter')
    await check('a title over the limit is not sent, stays in the field and says why', async () => {
      assert.equal(
        await column(page, 'Doing').locator('.char-count.is-over').textContent(),
        '301/300'
      )
      assert.equal(await doing.getAttribute('aria-invalid'), 'true')
      await toast(page).getByText('The card title is too long (at most 300 characters).').waitFor()
      assert.equal((await doing.inputValue()).length, 301)
      assert.equal(commandsSent(scenario).length, 4)
    })
    await check('leaving a title over the limit keeps it too', async () => {
      await column(page, 'Todo').locator('h2').click()
      assert.equal((await doing.inputValue()).length, 301)
      assert.equal(commandsSent(scenario).length, 4)
    })
    await scenario.shot('quick-add-too-long-light-700')
    await scenario.setTheme('dark')
    await scenario.shot('quick-add-too-long-dark-700')

    const held = scenario.hold('board.command')
    await quickAddButton(page, 'Todo').click()
    await page.keyboard.type('Pending card')
    await page.keyboard.press('Enter')
    const pending = card(page, 'Pending card')
    await check(
      'a card the worker has not answered for yet has no menu, and F2 does nothing',
      async () => {
        await pending.waitFor()
        assert.equal(await pending.locator('.card-menu').count(), 0)
        await pending.focus()
        await page.keyboard.press('F2')
        assert.equal(await page.getByRole('textbox', { name: 'Card title' }).count(), 0)
      }
    )
    held.release()
    await answered(page)
    await check('…until the worker has it', async () =>
      assert.equal(await pending.locator('.card-menu').count(), 1)
    )
  }
}

const TASKS = Array.from({ length: 30 }, (_, n) => `Task ${String(n + 1).padStart(2, '0')}`)

export const quickAddScrollFixture: Fixture = {
  name: 'Quick add in a long column',
  async run({ check, open }) {
    const scenario = await open({
      width: 320,
      theme: 'dark',
      setUp: ({ storage }) => plainBoard({ Todo: TASKS })(storage)
    })
    const { page } = scenario
    await waitForBoard(page)
    const list = column(page, 'Todo').locator('.card-list')
    await quickAddButton(page, 'Todo').click()
    await page.keyboard.type('Task 31')
    await page.keyboard.press('Enter')
    await answered(page)
    await check('the new card is scrolled into view at the end of the list', async () => {
      await until('the list to reach its end', () =>
        list.evaluate(
          (element) => element.scrollTop + element.clientHeight >= element.scrollHeight - 1
        )
      )
      const box = await card(page, 'Task 31').boundingBox()
      const frame = await list.boundingBox()
      assert.ok(box && frame && box.y + box.height <= frame.y + frame.height + 1, 'card in view')
    })
    await scenario.shot('quick-add-dark-320-long')
    const field = quickAddField(page, 'Todo')
    await field.fill('x'.repeat(301))
    await page.keyboard.press('Enter')
    await toast(page).getByText('The card title is too long').waitFor()
    await check(
      'a message never covers the field at the foot of the panel it answers',
      async () => {
        const box = await field.boundingBox()
        assert.ok(box, 'the field is on screen')
        const hit = await page.evaluate(
          ({ x, y }) => document.elementFromPoint(x, y)?.getAttribute('aria-label') ?? null,
          { x: box.x + box.width / 2, y: box.y + box.height / 2 }
        )
        assert.equal(hit, 'New card in Todo')
        await inView(page, toast(page).locator('.toast'))
      }
    )
    await scenario.shot('toast-dark-320-top')
  }
}

export const quickAddKeyFixture: Fixture = {
  name: 'The N key',
  async run({ check, open }) {
    const scenario = await open({ width: 1100, setUp: seedBoard })
    const { page } = scenario
    await waitForBoard(page)

    await card(page, 'Speed up the search index').focus()
    await page.keyboard.press('n')
    await check("N opens the first column's quick add, from a card in another column", async () =>
      assert.equal(await focusedName(page), 'New card in Todo')
    )
    await page.keyboard.press('n')
    await check('N typed in the field is a letter of the title', async () =>
      assert.equal(await quickAddField(page, 'Todo').inputValue(), 'n')
    )
    await page.keyboard.press('Escape')

    await page.getByRole('searchbox', { name: 'Search cards' }).click()
    await page.keyboard.press('n')
    await check('N typed in the search field searches', async () => {
      assert.equal(await page.getByRole('searchbox').inputValue(), 'n')
      assert.equal(await quickAddField(page, 'Todo').count(), 0)
    })
    await page.keyboard.press('Escape')

    await card(page, 'Write the release notes').focus()
    await page.keyboard.press('Delete')
    await dialog(page).waitFor()
    await page.keyboard.press('n')
    await check('N does nothing while a dialog is open', async () => {
      assert.equal(await quickAddField(page, 'Todo').count(), 0)
      assert.equal(await dialog(page).count(), 1)
    })
    await page.keyboard.press('Escape')

    await columnMenuButton(page, 'Doing').click()
    await menu(page).waitFor()
    await page.keyboard.press('n')
    await check('N does nothing while a menu is open', async () =>
      assert.equal(await quickAddField(page, 'Todo').count(), 0)
    )
    await page.keyboard.press('Escape')
    await page.keyboard.press('Shift+N')
    await check('Shift+N and the other chords are left alone', async () => {
      assert.equal(await quickAddField(page, 'Todo').count(), 0)
      assert.deepEqual(commandTypes(scenario), [])
    })
  }
}

const FULL = Array.from({ length: 300 }, (_, n) => `Task ${String(n + 1).padStart(3, '0')}`)

export const quickAddRefusedFixture: Fixture = {
  name: 'Quick add refused by the worker',
  async run({ check, open }) {
    const scenario = await open({
      width: 700,
      setUp: ({ storage }) => plainBoard({ Todo: FULL })(storage)
    })
    const { page } = scenario
    await waitForBoard(page)
    await quickAddButton(page, 'Doing').click()
    await page.keyboard.type('One card too many')
    await page.keyboard.press('Enter')
    await answered(page)
    await check("the worker's refusal shows, and the title comes back into the field", async () => {
      await toast(page).getByText('The board is full (at most 300 cards).').waitFor()
      assert.equal(await quickAddField(page, 'Doing').inputValue(), 'One card too many')
      assert.equal(scenario.board().cards.length, 300)
      assert.equal(await column(page, 'Doing').locator('.card').count(), 0)
      assert.equal(commandsSent(scenario).length, 1)
    })
    await scenario.shot('toast-light-700')
    await scenario.setTheme('dark')
    await scenario.shot('toast-dark-700')
  }
}
