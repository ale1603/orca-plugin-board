import assert from 'node:assert/strict'
import type { Fixture } from './checks'
import {
  commandsSent,
  grab,
  liveText,
  middleOf,
  moveTo,
  placeholder,
  plainBoard,
  settled,
  topOf
} from './drag-helpers'
import {
  card,
  cardTitles,
  column,
  pageScrollsX,
  titlesByColumn,
  waitForBoard
} from './page-helpers'

const TASKS = Array.from({ length: 30 }, (_, n) => `Task ${String(n + 1).padStart(2, '0')}`)

export const autoScrollFixture: Fixture = {
  name: 'Auto-scroll in a narrow sidebar',
  async run({ check, open }) {
    const scenario = await open({
      width: 320,
      setUp: ({ storage }) => plainBoard({ Todo: TASKS, Doing: ['Pair on the parser'] })(storage)
    })
    const { page } = scenario
    await waitForBoard(page)
    const list = column(page, 'Todo').locator('.card-list')

    await grab(page, card(page, 'Task 01'))
    const box = await list.boundingBox()
    assert.ok(box)
    await moveTo(page, { x: box.x + box.width / 2, y: box.y + box.height - 4 })
    await check('a long column scrolls down while the pointer rests near its bottom edge', () =>
      list.evaluate(
        (element) =>
          new Promise<void>((resolve, reject) => {
            const started = Date.now()
            const wait = (): void => {
              if (element.scrollTop + element.clientHeight >= element.scrollHeight - 1) {
                resolve()
              } else if (Date.now() - started > 8_000) {
                reject(new Error(`stopped at ${element.scrollTop}`))
              } else {
                requestAnimationFrame(wait)
              }
            }
            wait()
          })
      )
    )
    await page.mouse.up()
    await settled(page)
    await check('the card lands at the end it was carried to', () =>
      assert.equal(titlesByColumn(scenario.board()).Todo?.at(-1), 'Task 01')
    )

    const board = page.locator('main.board')
    // The list is scrolled to its end now: Task 30 is on screen.
    await grab(page, card(page, 'Task 30'))
    await moveTo(page, { x: 317, y: 300 })
    await check('the board scrolls sideways while the pointer rests near its right edge', () =>
      page.waitForFunction(
        () => {
          const element = document.querySelector('main.board')
          return (
            element !== null && element.scrollLeft >= element.scrollWidth - element.clientWidth - 1
          )
        },
        undefined,
        { timeout: 8_000 }
      )
    )
    await moveTo(page, await middleOf(column(page, 'Done')))
    await scenario.shot('drag-light-320-scrolled')
    await page.mouse.up()
    await settled(page)
    await check('the card lands in the column scrolled into view', async () => {
      assert.deepEqual(titlesByColumn(scenario.board()).Done, ['Task 30'])
      assert.ok((await board.evaluate((element) => element.scrollLeft)) > 0)
      assert.equal(await pageScrollsX(page), false)
    })
  }
}

// About 290 characters with spaces, so it wraps and clamps; titles are capped at 300.
const LONG = `Untangle ${'the release checklist and every step that depends on it '.repeat(5)}today`
const EMOJI = '🚀 Ship the 👩‍💻 release 🎉🎉'
const HEBREW = 'כתוב את הערות השחרור'
const ARABIC = 'اكتب ملاحظات الإصدار للنسخة الجديدة'

export const hostileTitlesFixture: Fixture = {
  name: 'Hostile titles at 320px',
  async run({ check, open }) {
    const scenario = await open({
      width: 320,
      theme: 'dark',
      setUp: ({ storage }) =>
        plainBoard({ Todo: [LONG, EMOJI, HEBREW, ARABIC], Doing: ['Plain card'] })(storage)
    })
    const { page } = scenario
    await waitForBoard(page)
    const long = card(page, 'Untangle')
    const height = (await long.boundingBox())?.height ?? 0

    await grab(page, long)
    await moveTo(page, await topOf(card(page, ARABIC)))
    await check('the gap of a tall card is exactly as tall as the card', async () => {
      assert.ok(height > 60, `the long card wraps (${height}px)`)
      const gap = (await placeholder(page).boundingBox())?.height ?? 0
      assert.ok(Math.abs(gap - height) < 1, `gap ${gap}px, card ${height}px`)
      assert.equal(await pageScrollsX(page), false)
    })
    await scenario.shot('drag-dark-320-hostile')
    const shown = await cardTitles(page, 'Todo')
    await page.mouse.up()
    await settled(page)
    await check(
      'a tall card dropped among emoji and right-to-left titles is stored where shown',
      () => {
        assert.notEqual(shown[0], LONG)
        assert.deepEqual(titlesByColumn(scenario.board()).Todo, shown)
      }
    )

    await card(page, HEBREW).focus()
    await page.keyboard.press('Space')
    await page.keyboard.press('ArrowRight')
    await check('the keyboard carries a right-to-left card across and names it', async () => {
      assert.equal(await liveText(page), 'Column Doing, position 2 of 2.')
      assert.deepEqual(await cardTitles(page, 'Doing'), ['Plain card', HEBREW])
    })
    await page.keyboard.press('Space')
    await settled(page)
    await check('…and drops it at the end of the other column', () => {
      assert.deepEqual(titlesByColumn(scenario.board()).Doing, ['Plain card', HEBREW])
      assert.equal(commandsSent(scenario).length, 2)
    })
    await check('an emoji title keeps its place and nothing overflows sideways', async () => {
      assert.equal((await cardTitles(page, 'Todo'))[0], EMOJI)
      assert.equal(await pageScrollsX(page), false)
    })
  }
}
