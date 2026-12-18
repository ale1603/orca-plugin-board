import assert from 'node:assert/strict'
import type { Page } from 'playwright-core'
import { LIMITS } from '../../src/shared/limits'
import type { Fixture } from './checks'
import {
  descriptionField,
  drawer,
  drawerButton,
  openCard,
  preview,
  saves,
  seedDescriptions
} from './drawer-helpers'
import { card, pageScrollsX, waitForBoard } from './page-helpers'
import { THEMES, WIDTHS } from './rule-helpers'
import { seedBoard } from './seed'

const DATES = 'Migrate the date helpers to the new locale API'

const HOSTILE = [
  '# Release <script>window.pwned = 1</script>',
  '',
  '<img src="https://example.com/x.png" onerror="window.pwned = 2"> <b>bold?</b>',
  '',
  '[the docs](https://example.com/docs) and [mail](mailto:team@example.com)',
  '',
  '[click me](javascript:window.pwned=3) [data](data:text/html,<b>x</b>) [file](file:///etc/hosts)',
  '',
  '![a chart](https://example.com/chart.png)',
  '',
  `A long line: ${'unbroken'.repeat(60)}`,
  '',
  '| a | b | c | d | e | f | g | h |',
  '|---|---|---|---|---|---|---|---|',
  `| ${'wide cell '.repeat(6)} | 2 | 3 | 4 | 5 | 6 | 7 | 8 |`,
  '',
  '> quoted',
  '',
  '- one',
  '  - two',
  '    - three',
  '',
  '```',
  'code <i>not html</i>',
  '```'
].join('\n')

// What in the preview could load, run or navigate.
const liveParts = (page: Page) =>
  preview(page).evaluate((root) =>
    [...root.querySelectorAll('*')]
      .filter(
        (element) =>
          /^(A|IMG|SCRIPT|IFRAME|OBJECT|EMBED|SVG|STYLE|LINK|FORM|VIDEO|AUDIO|SOURCE)$/i.test(
            element.tagName
          ) ||
          [...element.attributes].some((attribute) => /^(on|href|src|style)/i.test(attribute.name))
      )
      .map((element) => element.outerHTML)
  )

export const hostileMarkdownFixture: Fixture = {
  name: 'Description preview: hostile Markdown is shown, never run',
  async run({ check, open }) {
    const scenario = await open({
      width: 1100,
      setUp: (world) => {
        seedBoard(world)
        seedDescriptions({
          'card-dates': HOSTILE,
          // The longest description, made of what is slowest to parse.
          'card-onboarding': '*a **a [b]( '
            .repeat(LIMITS.description / 12)
            .slice(0, LIMITS.description)
        })(world)
      }
    })
    const { page } = scenario
    await waitForBoard(page)
    const url = page.url()

    await openCard(page, DATES)
    await check('a card with notes opens on them rendered', async () => {
      await preview(page).waitFor()
      assert.equal(await drawerButton(page, 'Preview').getAttribute('aria-pressed'), 'true')
    })
    await check('nothing in the preview can load, run or navigate', async () => {
      assert.deepEqual(await liveParts(page), [])
      assert.equal(await page.evaluate(() => Reflect.get(window, 'pwned')), undefined)
    })
    await check('raw HTML shows as text', async () => {
      const text = (await preview(page).textContent()) ?? ''
      assert.ok(text.includes('<script>window.pwned = 1</script>'), text)
      assert.ok(text.includes('<b>bold?</b>'))
      assert.ok(text.includes('code <i>not html</i>'))
    })
    await check(
      'allowed links show their text and address; other addresses stay text',
      async () => {
        assert.deepEqual(await preview(page).locator('.md-link').allTextContents(), [
          'the docs',
          'mail'
        ])
        assert.deepEqual(await preview(page).locator('.md-url').allTextContents(), [
          'https://example.com/docs',
          'mailto:team@example.com',
          'https://example.com/chart.png'
        ])
        const text = (await preview(page).textContent()) ?? ''
        assert.ok(text.includes('[click me](javascript:window.pwned=3)'), text)
        assert.ok(text.includes('[file](file:///etc/hosts)'))
        assert.equal(await preview(page).locator('.md-image').textContent(), 'Image: a chart')
      }
    )
    await preview(page).locator('.md-link').first().click()
    await check('a click on a link goes nowhere', async () => {
      assert.equal(page.url(), url)
      await drawer(page).waitFor()
    })

    for (const theme of THEMES) {
      await scenario.setTheme(theme)
      for (const width of WIDTHS) {
        await scenario.resize(width)
        await scenario.shot(`description-preview-${theme}-${width}`)
        await check(`${theme} ${width}px: long lines wrap; only a wide table scrolls`, async () => {
          assert.equal(await pageScrollsX(page), false)
          const box = await drawer(page).boundingBox()
          assert.ok(box && Math.round(box.x + box.width) <= width, JSON.stringify(box))
          const wide = await preview(page).evaluate(
            (root) => root.scrollWidth > root.clientWidth + 1
          )
          assert.equal(wide, false)
        })
      }
    }
    await scenario.resize(1100)
    await drawerButton(page, 'Write').click()
    await check('Write shows the source with the caret at its end', async () => {
      assert.equal(await descriptionField(page).inputValue(), HOSTILE)
      assert.equal(
        await descriptionField(page).evaluate((field) =>
          field instanceof HTMLTextAreaElement ? field.selectionStart : -1
        ),
        HOSTILE.length
      )
    })
    for (const theme of THEMES) {
      await scenario.setTheme(theme)
      for (const width of WIDTHS) {
        await scenario.resize(width)
        await scenario.shot(`description-source-${theme}-${width}`)
      }
    }
    await scenario.setTheme('light')
    await scenario.resize(1100)

    const started = Date.now()
    await card(page, 'Draft the onboarding checklist').click()
    await check('the longest hostile description renders without freezing the panel', async () => {
      await preview(page).waitFor()
      assert.ok(Date.now() - started < 3000, `${Date.now() - started} ms`)
      assert.deepEqual(await liveParts(page), [])
      // The page still answers.
      assert.equal(await page.evaluate(() => 1 + 1), 2)
    })
    await check('nothing was saved: opening and reading change nothing', async () =>
      assert.equal(saves(scenario).length, 0)
    )
  }
}
