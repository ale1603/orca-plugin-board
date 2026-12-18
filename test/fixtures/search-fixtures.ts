import assert from 'node:assert/strict'
import type { Page } from 'playwright-core'
import type { Fixture } from './checks'
import {
  commandsSent,
  focusedCardId,
  grab,
  move,
  moveTo,
  plainBoard,
  settled,
  topOf
} from './drag-helpers'
import { focusedName, until } from './edit-helpers'
import { card, cardTitles, column, titlesByColumn, waitForBoard } from './page-helpers'

const TODO = [
  'Update the résumé template',
  'Fix flaky login test',
  'Plan the RESUME workshop',
  'Write the release notes'
]
const DOING = ['Review the résumé copy', 'Pair on the parser']

const searchbox = (page: Page) => page.getByRole('searchbox', { name: 'Search cards' })
const pill = (page: Page, name: string) => column(page, name).locator('.column-count')
const matchesSaid = (page: Page) =>
  page.getByRole('search').locator('[aria-live="polite"]').textContent()

export const searchFixture: Fixture = {
  name: 'Search',
  async run({ check, open }) {
    const scenario = await open({
      width: 1100,
      setUp: ({ storage }) => plainBoard({ Todo: TODO, Doing: DOING, Review: ['Ship it'] })(storage)
    })
    const { page } = scenario
    await waitForBoard(page)

    await card(page, 'Pair on the parser').focus()
    await page.keyboard.press('Control+f')
    await check('Ctrl+F in the panel goes to the search field', async () =>
      assert.equal(await focusedName(page), 'Search cards')
    )
    await page.keyboard.type('resume')
    await check('cards match their title without regard to case or accents', async () => {
      assert.deepEqual(await cardTitles(page, 'Todo'), [
        'Update the résumé template',
        'Plan the RESUME workshop'
      ])
      assert.deepEqual(await cardTitles(page, 'Doing'), ['Review the résumé copy'])
    })
    await check('the columns say how many of their cards are shown', async () => {
      assert.equal(await pill(page, 'Todo').textContent(), '2 of 4')
      assert.equal(await pill(page, 'Todo').getAttribute('aria-label'), '2 of 4 cards shown')
      assert.equal(await pill(page, 'Doing').textContent(), '1 of 2')
    })
    await check(
      'a column with none that match says so; an empty one still says it is empty',
      async () => {
        await column(page, 'Review').getByText('No cards match').waitFor()
        await column(page, 'Done').getByText('No cards', { exact: true }).waitFor()
        assert.equal(await pill(page, 'Done').textContent(), '0')
        assert.equal(await pill(page, 'Review').textContent(), '0 of 1')
      }
    )
    await check('the number of matches is said politely', async () =>
      assert.equal(await matchesSaid(page), '3 cards match.')
    )
    await scenario.shot('search-light-1100')
    await scenario.setTheme('dark')
    await scenario.shot('search-dark-1100')
    await scenario.setTheme('light')
    await searchbox(page).fill('  RÉSUMÉ   ')
    await check('accents and capitals in the search itself do not matter either', async () =>
      assert.equal(await matchesSaid(page), '3 cards match.')
    )

    await card(page, 'Update the résumé template').focus()
    await page.keyboard.press('ArrowDown')
    await check('arrow keys skip the cards the search hides', async () =>
      assert.equal(await focusedCardId(page), 'todo-3')
    )
    await grab(page, card(page, 'Review the résumé copy'))
    await moveTo(page, await topOf(card(page, 'Plan the RESUME workshop')))
    await check('while a card is carried the cards the search hides stay hidden', async () =>
      assert.deepEqual(await cardTitles(page, 'Todo'), [
        'Update the résumé template',
        'Review the résumé copy',
        'Plan the RESUME workshop'
      ])
    )
    await page.mouse.up()
    await settled(page)
    await check(
      'a drop between shown cards lands between the same cards in the stored order',
      () => {
        assert.deepEqual(titlesByColumn(scenario.board()).Todo, [
          'Update the résumé template',
          'Fix flaky login test',
          'Review the résumé copy',
          'Plan the RESUME workshop',
          'Write the release notes'
        ])
        assert.deepEqual(commandsSent(scenario), [move('doing-1', 'col-todo', 2)])
      }
    )
    await check('the search is still on after the drop', async () => {
      assert.equal(await pill(page, 'Todo').textContent(), '3 of 5')
      assert.equal(await pill(page, 'Doing').textContent(), '0 of 1')
    })

    await scenario.request('board.command', {
      command: { type: 'card.add', columnId: 'col-done', title: 'Résumé tips' }
    })
    await check('a change pushed by the worker keeps the search', async () => {
      await column(page, 'Done').getByText('Résumé tips').waitFor()
      assert.equal(await pill(page, 'Done').textContent(), '1 of 1')
      assert.equal(await searchbox(page).inputValue(), '  RÉSUMÉ   ')
    })
    await page.reload()
    await waitForBoard(page)
    await check('a reload of the page keeps the search', async () => {
      assert.equal(await searchbox(page).inputValue(), '  RÉSUMÉ   ')
      assert.equal(await pill(page, 'Todo').textContent(), '3 of 5')
    })

    await searchbox(page).fill('zebra')
    await check('when nothing matches the board says so once, and each column too', async () => {
      assert.equal(
        await page.getByRole('search').locator('.search-nothing').textContent(),
        'No cards match “zebra”.'
      )
      assert.equal(await page.getByText('No cards match', { exact: true }).count(), 4)
      assert.equal(await matchesSaid(page), 'No cards match.')
    })
    await scenario.shot('search-nothing-light-1100')
    await searchbox(page).press('Escape')
    await check('Escape clears the search and keeps the focus in the field', async () => {
      assert.equal(await searchbox(page).inputValue(), '')
      assert.equal(await focusedName(page), 'Search cards')
      assert.equal(await pill(page, 'Todo').textContent(), '5')
      assert.equal(await page.locator('.card').count(), 8)
    })
    await searchbox(page).fill('parser')
    await page.getByRole('button', { name: 'Clear search' }).click()
    await check('the clear button empties it and keeps the focus there', async () => {
      assert.equal(await searchbox(page).inputValue(), '')
      assert.equal(await focusedName(page), 'Search cards')
    })
    await check('the search sent no command of its own', () =>
      until('nothing more', () => commandsSent(scenario).length === 1)
    )
  }
}
