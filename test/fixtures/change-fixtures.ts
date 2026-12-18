import assert from 'node:assert/strict'
import type { Page } from 'playwright-core'
import type { Fixture } from './checks'
import {
  belowCards,
  commandsSent,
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
import {
  card,
  cardTitles,
  column,
  notices,
  titlesByColumn,
  toast,
  waitForBoard
} from './page-helpers'
import { seedBoard } from './seed'

const loads = (scenario: { requests: { name: string }[] }): number =>
  scenario.requests.filter((entry) => entry.name === 'board.load').length

// The board changing while a card is carried, and a worker that is slow or says no.
export const boardChangesFixture: Fixture = {
  name: 'Drag while the board changes',
  async run({ check, open }) {
    const scenario = await open({ width: 1100, theme: 'dark', setUp: seedBoard })
    const { page } = scenario
    await waitForBoard(page)

    await grab(page, card(page, 'Fix flaky login test'))
    await moveTo(page, await topOf(card(page, 'Handle empty states in the export dialog')))
    const seen = loads(scenario)
    // Meanwhile another panel puts a card at the top of Review, renames one and adds a column.
    await scenario.request('board.command', {
      command: move('card-onboarding', 'col-review', 0)
    })
    await scenario.request('board.command', {
      command: { type: 'card.rename', cardId: 'card-storage', title: 'Document the limits' }
    })
    await scenario.request('board.command', { command: { type: 'column.add', name: 'Blocked' } })
    await check(
      'a push during a drag is loaded but held: the board under the pointer stays',
      async () => {
        const deadline = Date.now() + 5_000
        while (loads(scenario) === seen && Date.now() < deadline) {
          await page.waitForTimeout(20)
        }
        assert.ok(loads(scenario) > seen, 'the page reloaded the board')
        await page.waitForTimeout(300)
        assert.equal(
          (await cardTitles(page, 'Review')).includes('Draft the onboarding checklist'),
          false
        )
        assert.equal(
          (await cardTitles(page, 'Doing')).includes('Draft the onboarding checklist'),
          true
        )
        assert.equal(await card(page, 'Document the plugin storage limits').count(), 1)
        assert.equal(await column(page, 'Blocked').count(), 0)
        assert.equal(await overlay(page).count(), 1)
      }
    )
    await page.mouse.up()
    await settled(page)
    await check(
      'after the drop the held change shows, and the card lands between the same cards',
      async () => {
        const review = [
          'Draft the onboarding checklist',
          'Speed up the search index rebuild',
          'Fix flaky login test',
          'Handle empty states in the export dialog',
          'Document the limits',
          'Clean up unused feature flags'
        ]
        assert.deepEqual(titlesByColumn(scenario.board()).Review, review)
        assert.deepEqual(await cardTitles(page, 'Review'), review)
        await column(page, 'Blocked').waitFor()
        assert.deepEqual(commandsSent(scenario), [move('card-login', 'col-review', 2)])
      }
    )

    await grab(page, card(page, 'Investigate the memory spike'))
    await moveTo(page, await middleOf(column(page, 'Done')))
    await scenario.request('board.command', {
      command: { type: 'card.delete', cardId: 'card-memory' }
    })
    await check('a card deleted elsewhere mid-drag ends the drag cleanly', async () => {
      await overlay(page).waitFor({ state: 'detached', timeout: 5_000 })
      assert.match((await liveText(page)) ?? '', /changed on the board meanwhile/)
      await page.mouse.up()
      await settled(page)
      assert.equal(commandsSent(scenario).length, 1)
      assert.equal(await notices(page).count(), 0)
      assert.equal(await card(page, 'Investigate the memory spike').count(), 0)
    })

    await grab(page, card(page, 'Migrate the date helpers'))
    await moveTo(page, await middleOf(column(page, 'Done')))
    await scenario.request('board.command', {
      command: { type: 'column.delete', columnId: 'col-doing', moveCardsTo: 'col-todo' }
    })
    await check(
      'a column deleted mid-drag (its cards moved away) ends the drag cleanly',
      async () => {
        await overlay(page).waitFor({ state: 'detached', timeout: 5_000 })
        await page.mouse.up()
        await settled(page)
        assert.equal(commandsSent(scenario).length, 1)
        assert.equal(await column(page, 'Doing').count(), 0)
        assert.equal(
          (await cardTitles(page, 'Todo')).includes(
            'Migrate the date helpers to the new locale API'
          ),
          true
        )
      }
    )
  }
}

export const workerAnswersFixture: Fixture = {
  name: 'Drag while the worker is slow or refuses',
  async run({ check, open }) {
    const scenario = await open({ width: 1100, setUp: seedBoard })
    const { page } = scenario
    await waitForBoard(page)

    const slow = scenario.hold('board.command')
    await grab(page, card(page, 'Write the release notes'))
    await moveTo(page, await middleOf(column(page, 'Done')))
    await page.mouse.up()
    await check('a slow worker: the move shows at once and the board waits for it', async () => {
      await page.locator('.board.is-busy').waitFor()
      assert.deepEqual(await cardTitles(page, 'Done'), ['Write the release notes'])
    })
    await grab(page, card(page, 'Fix flaky login test'))
    await moveTo(page, await middleOf(column(page, 'Done')))
    await check('no second drag starts before the first move is answered', async () => {
      assert.equal(await overlay(page).count(), 0)
      assert.equal(await page.locator('.card.is-placeholder').count(), 0)
    })
    await page.mouse.up()
    slow.release()
    await settled(page)
    await check(
      'once answered, the page and the worker agree and only one move was sent',
      async () => {
        assert.deepEqual(titlesByColumn(scenario.board()).Done, ['Write the release notes'])
        assert.deepEqual(await cardTitles(page, 'Done'), ['Write the release notes'])
        assert.deepEqual(commandsSent(scenario), [move('card-notes', 'col-done', 0)])
      }
    )

    const refused = scenario.hold('board.command')
    await grab(page, card(page, 'Fix flaky login test'))
    await moveTo(page, await middleOf(column(page, 'Done')))
    await page.mouse.up()
    await page.locator('.board.is-busy').waitFor()
    await scenario.shot('drag-light-1100-pending')
    // Another panel deletes the card before the worker reads the move.
    await scenario.request('board.command', {
      command: { type: 'card.delete', cardId: 'card-login' }
    })
    refused.release()
    await settled(page)
    await check("a refused move: the worker's board comes back and its reason shows", async () => {
      await toast(page).getByText('Card not found.').waitFor()
      assert.equal(await notices(page).count(), 0)
      assert.equal(await card(page, 'Fix flaky login test').count(), 0)
      assert.deepEqual(await cardTitles(page, 'Done'), ['Write the release notes'])
    })
    await check('a refused move is never sent again', async () => {
      await page.waitForTimeout(300)
      assert.equal(commandsSent(scenario).length, 2)
    })
  }
}

// Holds the drop glide where it is, so the next press is sure to arrive while it runs.
const pauseGlide = (page: Page): Promise<void> =>
  page
    .waitForFunction(() =>
      document.getAnimations().some((animation) => {
        const effect = animation.effect
        const target = effect instanceof KeyframeEffect ? effect.target : null
        const gliding = target instanceof Element && target.classList.contains('card-overlay')
        if (gliding) {
          animation.pause()
        }
        return gliding
      })
    )
    .then(() => undefined)

export const quickDragsFixture: Fixture = {
  name: 'A drag right after another',
  async run({ check, open }) {
    const scenario = await open({ width: 1100, setUp: seedBoard })
    const { page } = scenario
    await waitForBoard(page)

    const first = scenario.hold('board.command')
    await grab(page, card(page, 'Write the release notes'))
    await moveTo(page, await middleOf(column(page, 'Done')))
    await page.mouse.up()
    await pauseGlide(page)
    await grab(page, card(page, 'Fix flaky login test'))
    await moveTo(page, await middleOf(column(page, 'Doing')))
    await check(
      'a press during the glide ends it, and waits while the move is unanswered',
      async () => {
        assert.equal(await overlay(page).count(), 0)
        assert.equal(await placeholder(page).count(), 0)
        await page.locator('.board.is-busy').waitFor()
      }
    )
    first.release()
    await page.locator('.board.is-ready').waitFor()
    await moveTo(page, await belowCards(page, 'Done'))
    await check('the drag starts once the move is answered, if the pointer moves on', async () => {
      assert.equal(await overlay(page).count(), 1)
      assert.deepEqual(await cardTitles(page, 'Done'), [
        'Write the release notes',
        'Fix flaky login test'
      ])
    })
    await page.mouse.up()
    await settled(page)
    await check('both moves are stored, in order, as shown', async () => {
      assert.deepEqual(commandsSent(scenario), [
        move('card-notes', 'col-done', 0),
        move('card-login', 'col-done', 1)
      ])
      assert.deepEqual(titlesByColumn(scenario.board()).Done, await cardTitles(page, 'Done'))
      assert.equal(await notices(page).count(), 0)
    })

    const second = scenario.hold('board.command')
    await grab(page, card(page, 'Add keyboard shortcuts'))
    await moveTo(page, await middleOf(column(page, 'Review')))
    await page.mouse.up()
    await page.locator('.board.is-busy').waitFor()
    await grab(page, card(page, 'Draft the onboarding checklist'))
    await moveTo(page, await middleOf(column(page, 'Review')))
    await page.mouse.up()
    second.release()
    await settled(page)
    await check(
      'a press released before the move is answered sends nothing and leaves nothing behind',
      async () => {
        assert.equal(commandsSent(scenario).length, 3)
        assert.equal(await overlay(page).count(), 0)
        assert.equal(await placeholder(page).count(), 0)
        assert.equal(
          (await cardTitles(page, 'Doing')).includes('Draft the onboarding checklist'),
          true
        )
        assert.deepEqual(titlesByColumn(scenario.board()).Review, await cardTitles(page, 'Review'))
      }
    )
  }
}
