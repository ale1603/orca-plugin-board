import assert from 'node:assert/strict'
import type { Fixture } from './checks'
import {
  card,
  cardTitles,
  column,
  columnsList,
  overflowsX,
  pageScrollsX,
  titlesByColumn,
  waitForBoard
} from './page-helpers'
import { SEEDED_RUN_STATES, seedBoard } from './seed'
import { TOKENS, type Theme } from './tokens'

const THEMES: Theme[] = ['light', 'dark']
const WIDTHS = [320, 700, 1100]

const RUN_LABELS: Record<string, string> = {
  'Speed up the search index rebuild': 'Running',
  'Handle empty states in the export dialog': 'Queued',
  'Document the plugin storage limits': 'Needs you',
  'Clean up unused feature flags': 'Done',
  'Migrate the date helpers to the new locale API': 'Failed'
}

// The seeded board as the person sees it, in both themes and three sidebar widths.
export const boardFixture: Fixture = {
  name: 'Seeded board',
  async run({ check, open }) {
    const scenario = await open({ setUp: seedBoard })
    const { page } = scenario
    await waitForBoard(page)
    const board = scenario.board()
    const expected = titlesByColumn(board)

    await check('the worker kept every seeded run state', () =>
      assert.deepEqual(
        Object.fromEntries(board.runs.map((run) => [run.id, run.state])),
        SEEDED_RUN_STATES
      )
    )
    await check('the board is a main landmark named Board', () =>
      page.getByRole('main', { name: 'Board' }).waitFor()
    )
    await check('the four columns are listed in order', async () =>
      assert.deepEqual(await page.getByRole('heading', { level: 2 }).allTextContents(), [
        'Todo',
        'Doing',
        'Review',
        'Done'
      ])
    )
    await check("each column lists its cards in the worker's order", async () => {
      for (const [name, titles] of Object.entries(expected)) {
        assert.deepEqual(await cardTitles(page, name), titles, name)
      }
    })
    await check('each column header counts its cards', async () => {
      for (const [name, titles] of Object.entries(expected)) {
        const count = column(page, name).locator('.column-count')
        assert.equal(await count.textContent(), String(titles.length), name)
        const label = `${titles.length} ${titles.length === 1 ? 'card' : 'cards'}`
        assert.equal(await count.getAttribute('aria-label'), label, name)
      }
    })
    await check('each card list is named after its column', async () => {
      for (const name of ['Todo', 'Doing', 'Review']) {
        await page.getByRole('list', { name: `${name} cards` }).waitFor()
      }
    })
    await check('Review shows its two rules', () =>
      column(page, 'Review').getByLabel('2 rules').waitFor()
    )
    await check('only Review has a rules badge', async () =>
      assert.equal(await page.locator('.column-rules').count(), 1)
    )
    await check('cards show where their runs stand', async () => {
      for (const [title, label] of Object.entries(RUN_LABELS)) {
        assert.equal(await card(page, title).locator('.card-meta').textContent(), label, title)
      }
      assert.equal(await card(page, 'Write the release notes').locator('.card-meta').count(), 0)
    })
    await check('an empty column says so', async () => {
      await column(page, 'Done').getByText('No cards').waitFor()
      assert.equal(await column(page, 'Done').getByRole('list').count(), 0)
    })
    await check('no notices when the worker has none', async () =>
      assert.equal(await page.getByRole('region', { name: 'Notices' }).count(), 0)
    )

    for (const theme of THEMES) {
      await scenario.setTheme(theme)
      for (const width of WIDTHS) {
        await scenario.resize(width)
        await scenario.shot(`board-${theme}-${width}`)
        await check(`${theme} ${width}px: the page itself never scrolls sideways`, async () =>
          assert.equal(await pageScrollsX(page), false)
        )
      }
    }
    await check('the theme follows the variables Orca sets', async () => {
      const color = await page.evaluate(() => getComputedStyle(document.body).backgroundColor)
      assert.equal(
        color,
        'rgb(20, 20, 20)',
        `dark background is ${TOKENS.dark['--orca-background']}`
      )
      assert.equal(await page.evaluate(() => getComputedStyle(document.body).colorScheme), 'dark')
    })

    await scenario.resize(320)
    await check('at 320px the columns scroll sideways and the next one peeks in', async () => {
      assert.equal(await overflowsX(page.locator('.board')), true)
      const box = await column(page, 'Doing').boundingBox()
      assert.ok(box && box.x < 320, 'Doing starts inside the viewport')
    })
    await scenario.resize(1100)
    await check('at 1100px all four columns fit without scrolling', async () =>
      assert.equal(await overflowsX(page.locator('.board')), false)
    )
    await check('a long title stops after four lines inside its card', async () => {
      const title = card(page, 'Bump the test runner').locator('.card-title')
      const size = await title.evaluate((element) => ({
        clamped: element.scrollHeight > element.clientHeight,
        height: element.clientHeight
      }))
      assert.ok(size.clamped && size.height <= 72, JSON.stringify(size))
    })
    await check('a long unbroken word wraps inside its card', async () =>
      assert.equal(await overflowsX(card(page, 'Find out why').locator('.card-title')), false)
    )

    await scenario.resize(700)
    await scenario.setTheme('light')
    await check('Tab reaches the first card and shows the focus ring', async () => {
      await page.locator('body').click({ position: { x: 1, y: 1 } })
      // The search field, the import button, the first column's menu, then its first card.
      await page.keyboard.press('Tab')
      await page.keyboard.press('Tab')
      await page.keyboard.press('Tab')
      await page.keyboard.press('Tab')
      const focused = await page.evaluate(() => {
        const element = document.activeElement
        return element instanceof HTMLElement
          ? { id: element.dataset.cardId, outline: getComputedStyle(element).outlineStyle }
          : undefined
      })
      assert.deepEqual(focused, { id: 'card-notes', outline: 'solid' })
    })
    await card(page, 'Fix flaky login test').hover()
    await scenario.shot('board-light-700-focus-hover')
    await scenario.setTheme('dark')
    await scenario.shot('board-dark-700-focus-hover')

    await check('a change made elsewhere reaches the page through board.changed', async () => {
      const loads = scenario.requests.filter((entry) => entry.name === 'board.load').length
      await scenario.request('board.command', {
        command: { type: 'card.add', columnId: 'col-done', title: 'Ship the beta' }
      })
      await column(page, 'Done').getByText('Ship the beta').waitFor({ timeout: 5_000 })
      assert.equal(await column(page, 'Done').locator('.column-count').textContent(), '1')
      const after = scenario.requests.filter((entry) => entry.name === 'board.load').length
      assert.ok(after > loads, 'the page loaded the board again')
    })
    await check('a push for a revision the page already has is ignored', async () => {
      const loads = scenario.requests.filter((entry) => entry.name === 'board.load').length
      const revision = scenario.board().revision
      await scenario.push('board.changed', { epoch: await scenario.epoch(), revision })
      await page.waitForTimeout(300)
      assert.equal(scenario.requests.filter((entry) => entry.name === 'board.load').length, loads)
    })
    await check('the panel itself sent no command', () =>
      assert.equal(scenario.requests.filter((entry) => entry.name !== 'board.load').length, 0)
    )
    await check('the columns are still listed once the page settles', () =>
      columnsList(page).waitFor()
    )
  }
}
