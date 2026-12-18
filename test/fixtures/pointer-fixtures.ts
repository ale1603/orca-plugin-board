import assert from 'node:assert/strict'
import type { Page } from 'playwright-core'
import type { Fixture } from './checks'
import {
  animationsStarted,
  belowCards,
  cardOf,
  commandsSent,
  countAnimations,
  dragTo,
  grab,
  liveText,
  middleOf,
  move,
  moveTo,
  overlay,
  placeholder,
  settled,
  topOf
} from './drag-helpers'
import { until } from './edit-helpers'
import { card, cardTitles, column, notices, titlesByColumn, waitForBoard } from './page-helpers'
import { seedBoard } from './seed'
import type { Theme } from './tokens'

const columnBoxes = (page: Page) =>
  page.locator('.column').evaluateAll((columns) =>
    columns.map((entry) => {
      const rect = entry.getBoundingClientRect()
      return [rect.x, rect.width].join(',')
    })
  )

// Dragging with the pointer between and inside columns, over the real worker.
function pointerFixture(theme: Theme): Fixture {
  return {
    name: `Pointer drag (${theme})`,
    async run({ check, open }) {
      const scenario = await open({ theme, width: 1100, setUp: seedBoard })
      const { page } = scenario
      await waitForBoard(page)
      const before = await columnBoxes(page)
      const login = card(page, 'Fix flaky login test')

      await grab(page, login)
      await moveTo(page, await topOf(card(page, 'Handle empty states in the export dialog')))
      await check('the picked up card follows the pointer above the board, lifted', async () => {
        assert.equal(await overlay(page).count(), 1)
        assert.equal(
          await overlay(page).locator('.card-title').textContent(),
          'Fix flaky login test'
        )
        const style = await overlay(page).evaluate((element) => getComputedStyle(element))
        assert.notEqual(style.boxShadow, 'none')
        assert.equal(style.pointerEvents, 'none')
      })
      await check(
        'a dashed gap opens where it will land and the source column closes up',
        async () => {
          assert.deepEqual(await cardTitles(page, 'Review'), [
            'Speed up the search index rebuild',
            'Fix flaky login test',
            'Handle empty states in the export dialog',
            'Document the plugin storage limits',
            'Clean up unused feature flags'
          ])
          assert.equal(await placeholder(page).count(), 1)
          assert.equal(await column(page, 'Review').locator('.card.is-placeholder').count(), 1)
          assert.equal((await cardTitles(page, 'Todo')).includes('Fix flaky login test'), false)
          const style = await placeholder(page).evaluate((element) => getComputedStyle(element))
          assert.equal(style.borderStyle, 'dashed')
        }
      )
      await check(
        'while dragging nothing is selectable and the cursor shows the grab',
        async () => {
          const style = await page
            .locator('main.board')
            .evaluate((element) => getComputedStyle(element))
          assert.equal(style.cursor, 'grabbing')
          assert.equal(style.userSelect, 'none')
        }
      )
      await check('the columns keep their place and width while a card is carried', async () =>
        assert.deepEqual(await columnBoxes(page), before)
      )
      await scenario.shot(`drag-${theme}-1100-mid`)
      await countAnimations(page)
      await page.mouse.up()
      await settled(page)
      await check('the dropped card glides into its slot', async () =>
        assert.equal(await animationsStarted(page), 1)
      )

      await check(
        'a move to another column is stored at the slot shown, with a new moveSeq',
        () => {
          const board = scenario.board()
          assert.deepEqual(titlesByColumn(board).Review, [
            'Speed up the search index rebuild',
            'Fix flaky login test',
            'Handle empty states in the export dialog',
            'Document the plugin storage limits',
            'Clean up unused feature flags'
          ])
          assert.equal(cardOf(board, 'card-login')?.moveSeq, 2)
          assert.deepEqual(commandsSent(scenario), [move('card-login', 'col-review', 1)])
          // Review starts two rules: one run each, queued behind the runs in flight.
          const runs = board.runs.filter((run) => run.cardId === 'card-login')
          assert.deepEqual(
            runs.map((run) => run.state),
            ['queued', 'queued']
          )
        }
      )
      await check('the page shows what the worker stored once the drop has settled', async () =>
        assert.deepEqual(await cardTitles(page, 'Review'), titlesByColumn(scenario.board()).Review)
      )

      const runsBefore = scenario.board().runs.length
      await dragTo(page, card(page, 'Write the release notes'), await belowCards(page, 'Todo'))
      await settled(page)
      await check('a reorder inside a column moves it to the end and queues nothing', () => {
        const board = scenario.board()
        assert.equal(titlesByColumn(board).Todo?.at(-1), 'Write the release notes')
        assert.equal(cardOf(board, 'card-notes')?.moveSeq, 1)
        assert.equal(board.runs.length, runsBefore)
      })

      await dragTo(
        page,
        card(page, 'Write the release notes'),
        await topOf(card(page, 'Add keyboard shortcuts to the settings page'))
      )
      await settled(page)
      await check('a card dragged to the top of its column lands first', () =>
        assert.equal(titlesByColumn(scenario.board()).Todo?.[0], 'Write the release notes')
      )

      await dragTo(
        page,
        card(page, 'Draft the onboarding checklist'),
        await middleOf(column(page, 'Done'))
      )
      await settled(page)
      await check('a card dropped on an empty column is its only card', async () => {
        assert.deepEqual(titlesByColumn(scenario.board()).Done, ['Draft the onboarding checklist'])
        assert.equal(await column(page, 'Done').getByText('No cards').count(), 0)
      })

      const sent = commandsSent(scenario).length
      await dragTo(
        page,
        card(page, 'Investigate the memory spike'),
        await middleOf(card(page, 'Investigate the memory spike'))
      )
      await settled(page)
      await check('a card released over its own slot sends nothing', () =>
        assert.equal(commandsSent(scenario).length, sent)
      )

      await grab(page, card(page, 'Investigate the memory spike'))
      await moveTo(page, await middleOf(column(page, 'Review')))
      await moveTo(page, { x: 550, y: 637 })
      await check('outside every column the card goes back to its slot', async () =>
        assert.equal(await column(page, 'Doing').locator('.card.is-placeholder').count(), 1)
      )
      await page.mouse.up()
      await settled(page)
      await check('a release outside every column cancels and says so', async () => {
        assert.equal(commandsSent(scenario).length, sent)
        assert.match((await liveText(page)) ?? '', /^Move cancelled\. Investigate the memory spike/)
      })

      await grab(page, card(page, 'Investigate the memory spike'))
      await moveTo(page, await middleOf(column(page, 'Done')))
      await page.keyboard.press('Escape')
      await check('Escape cancels a pointer drag at once', async () => {
        await overlay(page).waitFor({ state: 'detached' })
        assert.equal(await placeholder(page).count(), 0)
        assert.equal(
          (await cardTitles(page, 'Doing')).includes(
            'Investigate the memory spike in the preview server'
          ),
          true
        )
      })
      await page.mouse.up()
      await check('nothing is sent after an Escape, not even on release', async () => {
        await settled(page)
        assert.equal(commandsSent(scenario).length, sent)
      })

      for (const [title, to] of [
        ['Speed up the search index rebuild', 'Done'],
        ['Fix flaky login test', 'Todo'],
        ['Speed up the search index rebuild', 'Doing']
      ] as const) {
        await dragTo(page, card(page, title), await belowCards(page, to))
        await settled(page)
      }
      await check('fast repeated drags are each stored, in order, with no error', async () => {
        const columns = titlesByColumn(scenario.board())
        assert.equal(columns.Doing?.at(-1), 'Speed up the search index rebuild')
        assert.equal(columns.Todo?.at(-1), 'Fix flaky login test')
        assert.equal(commandsSent(scenario).length, sent + 3)
        assert.equal(await notices(page).count(), 0)
        for (const [name, titles] of Object.entries(columns)) {
          assert.deepEqual(await cardTitles(page, name), titles, name)
        }
      })
    }
  }
}

export const pointerLightFixture = pointerFixture('light')
export const pointerDarkFixture = pointerFixture('dark')

export const reducedMotionFixture: Fixture = {
  name: 'Pointer drag with reduced motion',
  async run({ check, open }) {
    const scenario = await open({ width: 1100, reducedMotion: 'reduce', setUp: seedBoard })
    const { page } = scenario
    await waitForBoard(page)
    await countAnimations(page)
    await grab(page, card(page, 'Fix flaky login test'))
    await moveTo(page, await middleOf(column(page, 'Done')))
    await page.mouse.up()
    await check('the drop does not animate when reduced motion is asked for', async () => {
      await settled(page)
      assert.equal(await animationsStarted(page), 0)
      assert.deepEqual(titlesByColumn(scenario.board()).Done, ['Fix flaky login test'])
    })
  }
}

// Task 6 risk: a reload that fails while a card is carried used to put the error banner above
// the board at once, moving the columns under the pointer.
export const reloadFailsMidDragFixture: Fixture = {
  name: 'Drag while a reload fails',
  async run({ check, open }) {
    const scenario = await open({ width: 1100, setUp: seedBoard })
    const { page } = scenario
    await waitForBoard(page)
    const done = column(page, 'Done')
    const top = () => done.evaluate((element) => element.getBoundingClientRect().top)
    await grab(page, card(page, 'Write the release notes'))
    await moveTo(page, await middleOf(done))
    const before = await top()
    const loads = () => scenario.requests.filter((entry) => entry.name === 'board.load').length
    const seen = loads()
    const failing = scenario.fail('board.load', 'timeout', 'Timed out.')
    await scenario.request('board.command', {
      command: { type: 'card.rename', cardId: 'card-login', title: 'Fix the login test' }
    })
    await check(
      'the failed reload leaves the board where it is under the carried card',
      async () => {
        await until('the reload', () => loads() > seen)
        await page.waitForTimeout(300)
        assert.equal(await notices(page).count(), 0)
        assert.equal(await top(), before)
      }
    )
    failing.stop()
    await page.mouse.up()
    await settled(page)
    await check(
      'after the drop the error shows, and the card landed where it was shown',
      async () => {
        await notices(page)
          .getByText(/^The board could not be reloaded/)
          .waitFor()
        assert.deepEqual(commandsSent(scenario), [move('card-notes', 'col-done', 0)])
        assert.deepEqual(titlesByColumn(scenario.board()).Done, ['Write the release notes'])
      }
    )
  }
}
