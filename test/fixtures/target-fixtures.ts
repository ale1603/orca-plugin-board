import assert from 'node:assert/strict'
import type { Locator } from 'playwright-core'
import type { Fixture } from './checks'
import { columnMenuButton, menu } from './edit-helpers'
import { openCard } from './drawer-helpers'
import { waitForBoard } from './page-helpers'
import { seedBoard } from './seed'

// The focused element's outline style: forced colors drop shadows and backgrounds, so a focus
// shown only by those is not shown there; an outline (even a transparent one) is.
const outlineOf = (locator: Locator): Promise<string> =>
  locator.evaluate((element) => getComputedStyle(element).outlineStyle)

export const targetFixture: Fixture = {
  name: 'Focus shows in forced colors, and small controls are 24px targets',
  async run({ check, open }) {
    const scenario = await open({ width: 1100, setUp: seedBoard })
    const { page } = scenario
    await waitForBoard(page)

    await check('icon buttons and the rules badge are at least 24 by 24 px', async () => {
      const sizes = await page.locator('.icon-button:visible, .column-rules').evaluateAll((all) =>
        all.map((element) => {
          const box = element.getBoundingClientRect()
          return { name: element.getAttribute('aria-label'), width: box.width, height: box.height }
        })
      )
      assert.ok(sizes.length > 4, `${sizes.length} controls`)
      const small = sizes.filter(({ width, height }) => width < 24 || height < 24)
      assert.deepEqual(small, [])
    })

    await page.emulateMedia({ forcedColors: 'active' })
    const search = page.getByRole('searchbox', { name: 'Search cards' })
    await search.focus()
    await check('the focused search field has an outline', async () =>
      assert.equal(await outlineOf(search), 'solid')
    )
    await scenario.shot('focus-forced-colors-search-1100')
    await columnMenuButton(page, 'Todo').focus()
    await page.keyboard.press('Enter')
    await menu(page).waitFor()
    await check('the focused menu item has an outline', async () =>
      assert.equal(await outlineOf(menu(page).locator('[role="menuitem"]:focus')), 'solid')
    )
    await scenario.shot('focus-forced-colors-menu-1100')
    await page.keyboard.press('Escape')
    await openCard(page, 'Write the release notes')
    const title = page.getByRole('textbox', { name: 'Card title', exact: true })
    await title.focus()
    await check('a focused text field in the drawer has an outline', async () =>
      assert.equal(await outlineOf(title), 'solid')
    )
    await scenario.shot('focus-forced-colors-drawer-1100')
  }
}
