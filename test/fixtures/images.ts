// Entry of `pnpm images` (bundled and started by scripts/fixtures.mjs after the panel is built as
// shipped): writes images/, the README and listing screenshots and the plugin icon. The
// screenshots are the invented board in the fixture harness, with Orca-like theme variables, not
// a real Orca. Run it after a visible change, then update docs/catalog-entry.example.json with the
// sizes and hashes it prints.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, readFile } from 'node:fs/promises'
import type { Browser } from 'playwright-core'
import { drawer, drawerButton, openCard, preview, seedDescriptions } from './drawer-helpers'
import { createScenario, launchChrome } from './harness'
import { waitForBoard } from './page-helpers'
import { seedBoard } from './seed'
import type { Theme } from './tokens'

const DIR = 'images'
// 16:10, wide enough for the four columns, drawn at twice the CSS size: 2080x1300 (Orca asks at
// least 1280x800 of a screenshot). Dates in en-US and UTC, whatever the machine.
const SIZE = { width: 1040, height: 650, locale: 'en-US', timezoneId: 'UTC' }

const DESCRIPTION = [
  'The rebuild takes about **40 seconds** on a large project.',
  '',
  '- Profile the tokenizer first',
  '- Skip files that did not change',
  '- Keep the old index until the new one is ready'
].join('\n')

async function screenshot(browser: Browser, name: string, theme: Theme, drawerOpen: boolean) {
  const scenario = await createScenario(browser, {
    ...SIZE,
    theme,
    setUp: (world) => {
      seedBoard(world)
      seedDescriptions({ 'card-search': DESCRIPTION })(world)
    }
  })
  try {
    await scenario.open()
    const { page } = scenario
    await waitForBoard(page)
    if (drawerOpen) {
      await openCard(page, 'Speed up the search index rebuild')
      await drawerButton(page, 'Preview').click()
      await preview(page).getByRole('listitem').first().waitFor()
      // No focus ring in the picture.
      await drawer(page).evaluate(() => {
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
      })
    }
    await page.mouse.move(0, SIZE.height - 1)
    await page.screenshot({ path: `${DIR}/${name}`, animations: 'disabled' })
    assert.deepEqual(scenario.errors, [], `${name}: console errors`)
  } finally {
    await scenario.close()
  }
}

// A plain board drawn with boxes: three columns, one card on its way to the next column.
const ICON_HTML = `<!doctype html><html><body style="margin:0;background:transparent">
<div style="position:relative;width:128px;height:128px;border-radius:28px;background:#1f2937">
  ${[14, 50, 86]
    .map(
      (left) =>
        `<div style="position:absolute;left:${left}px;top:18px;width:28px;height:92px;border-radius:7px;background:#374151"></div>`
    )
    .join('')}
  ${[
    [18, 24],
    [18, 46],
    [54, 24],
    [90, 24],
    [90, 46],
    [90, 68]
  ]
    .map(
      ([left, top]) =>
        `<div style="position:absolute;left:${left}px;top:${top}px;width:20px;height:16px;border-radius:4px;background:#e5e7eb"></div>`
    )
    .join('')}
  <div style="position:absolute;left:42px;top:54px;width:24px;height:19px;border-radius:5px;background:#60a5fa;box-shadow:0 3px 8px rgba(0,0,0,0.45)"></div>
</div></body></html>`

async function icon(browser: Browser, name: string) {
  const page = await browser.newPage({
    viewport: { width: 128, height: 128 },
    deviceScaleFactor: 1
  })
  try {
    await page.setContent(ICON_HTML)
    await page.screenshot({ path: `${DIR}/${name}`, omitBackground: true })
  } finally {
    await page.close()
  }
}

async function describe(name: string) {
  const bytes = await readFile(`${DIR}/${name}`)
  const sha256 = createHash('sha256').update(bytes).digest('hex')
  // A PNG's IHDR: width and height as big-endian 32-bit numbers at bytes 16 and 20.
  console.log(
    `${DIR}/${name}: ${bytes.readUInt32BE(16)}x${bytes.readUInt32BE(20)}, ${bytes.length} bytes, sha256 ${sha256}`
  )
}

await mkdir(DIR, { recursive: true })
const browser = await launchChrome()
try {
  await screenshot(browser, 'board.png', 'light', false)
  await screenshot(browser, 'card.png', 'dark', true)
  await icon(browser, 'icon.png')
} finally {
  await browser.close()
}
for (const name of ['board.png', 'card.png', 'icon.png']) await describe(name)
