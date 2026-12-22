import assert from 'node:assert/strict'
import type { Page } from 'playwright-core'
import type { Fixture } from './checks'
import { commandsSent } from './drag-helpers'
import { drawer, drawerButton, focusInDrawer, openCard } from './drawer-helpers'
import { answered, focusedName, menu, until } from './edit-helpers'
import { card, pageScrollsX, toast, waitForBoard } from './page-helpers'
import { seedAgents, THEMES, WIDTHS } from './rule-helpers'
import { seedBoard } from './seed'

const DATES = 'Migrate the date helpers to the new locale API'
const SEARCH = 'Speed up the search index rebuild'
const EXPORT = 'Handle empty states in the export dialog'
const RULE_OFF = 'The rule is off; turn it on to retry.'

const menuButton = (page: Page, title: string) =>
  card(page, title).getByRole('button', { name: `Actions for ${title}` })

// Each run as the drawer shows it: its state line, then its buttons.
const rows = (page: Page): Promise<string[]> =>
  drawer(page)
    .locator('.run-row')
    .evaluateAll((all) =>
      all.map((row) =>
        [
          row.querySelector('.run-head')?.textContent,
          ...[...row.querySelectorAll('button')].map((button) => button.textContent)
        ].join(' / ')
      )
    )

const focusedRun = (page: Page): Promise<string | null | undefined> =>
  page.evaluate(() => document.activeElement?.closest('.run-row')?.getAttribute('data-run-id'))

const ruleSwitchTo = (enabled: boolean) => ({
  command: { type: 'rule.update', ruleId: 'rule-code-review', enabled }
})

export const runHistoryFixture: Fixture = {
  name: 'Run history in the card drawer: retry and dismiss',
  async run({ check, open }) {
    // The worker checks live runs against Orca at most every 30 s; seedAgents keeps it from
    // ending the runs this fixture starts if it takes longer than that.
    const scenario = await open({
      width: 1100,
      setUp: (world) => {
        seedBoard(world)
        seedAgents(world.host)
      }
    })
    const { page } = scenario
    await waitForBoard(page)

    await card(page, DATES).hover()
    await menuButton(page, DATES).click()
    await check('the card menu no longer has a history entry: it is in the drawer', async () =>
      assert.deepEqual(await menu(page).getByRole('menuitem').allTextContents(), [
        'Rename',
        'Delete card…'
      ])
    )
    await page.keyboard.press('Escape')

    await openCard(page, 'Write the release notes')
    await check('a card without runs says so in its drawer', async () =>
      drawer(page).getByText('No runs yet.').waitFor()
    )
    await openCard(page, DATES)
    await check('the drawer lists the card’s run with the reason it failed', async () => {
      await until('the run', async () => (await rows(page)).length === 1)
      assert.deepEqual(await rows(page), ['Code review Failed / Open in Orca / Retry / Dismiss'])
      await drawer(page).getByText('The agent ended with outcome "failure".').waitFor()
      assert.match((await drawer(page).locator('.run-when').textContent()) ?? '', /^Review · /)
    })

    await scenario.request('board.command', ruleSwitchTo(false))
    const retry = drawerButton(page, 'Retry')
    await check('with its rule off, Retry is marked off and says why', async () => {
      await until('off', async () => (await retry.getAttribute('aria-disabled')) === 'true')
      assert.equal(await retry.getAttribute('title'), RULE_OFF)
    })
    await retry.click({ force: true })
    await check('pressing it says why and sends nothing', async () => {
      await toast(page).getByText(RULE_OFF).waitFor()
      assert.equal(commandsSent(scenario).length, 0)
    })
    await scenario.request('board.command', ruleSwitchTo(true))
    await until('on', async () => (await retry.getAttribute('aria-disabled')) === null)
    await retry.click()
    await answered(page)
    await check(
      'Retry queues a new attempt above the failed run, which keeps only Dismiss',
      async () => {
        assert.deepEqual(commandsSent(scenario), [{ type: 'run.retry', runId: 'run-3' }])
        assert.deepEqual(await rows(page), [
          'Code review Queued / Dismiss',
          'Code review Failed / Open in Orca / Dismiss'
        ])
        assert.match(
          (await drawer(page).locator('.run-when').first().textContent()) ?? '',
          /^Review · retry 1 · /
        )
        await until(
          'the focus on the failed run’s Dismiss',
          async () => (await focusedRun(page)) === 'run-3'
        )
      }
    )
    for (const theme of THEMES) {
      await scenario.setTheme(theme)
      for (const width of WIDTHS) {
        await scenario.resize(width)
        await scenario.shot(`run-history-${theme}-${width}`)
        await check(`${theme} ${width}px: the history fits`, async () => {
          assert.equal(await pageScrollsX(page), false)
          const box = await drawer(page).locator('.run-list').boundingBox()
          assert.ok(box && box.x >= 0 && box.x + box.width <= width, JSON.stringify(box))
        })
      }
    }
    await scenario.setTheme('light')
    await scenario.resize(1100)

    await page.keyboard.press('Enter')
    await answered(page)
    await page.keyboard.press('Enter')
    await answered(page)
    await check(
      'once the last button has gone, the focus stays in the drawer, on the runs',
      async () => {
        assert.deepEqual(await rows(page), ['Code review Dismissed', 'Code review Dismissed'])
        await until('the runs', async () => (await focusInDrawer(page)) === 'Runs')
      }
    )
    await page.keyboard.press('Escape')
    await check('Escape closes the drawer; the focus goes back to the card', async () => {
      assert.equal(await drawer(page).count(), 0)
      await until('the focus', async () => (await focusedName(page)) === 'card-dates')
    })

    await card(page, SEARCH).focus()
    await page.keyboard.press('Enter')
    await check(
      'the keyboard reaches a running run, whose Dismiss says the agent keeps going',
      async () => {
        await until('the runs', async () => (await rows(page)).length === 2)
        assert.deepEqual(await rows(page), [
          'Security pass Done / Dismiss',
          'Code review Running / Open in Orca / Dismiss'
        ])
        const dismiss = drawer(page)
          .locator('.run-row')
          .nth(1)
          .getByRole('button', { name: 'Dismiss' })
        assert.match((await dismiss.getAttribute('title')) ?? '', /the agent keeps going in Orca/)
      }
    )
    await drawer(page).getByRole('button', { name: 'Open in Orca' }).click()
    await check('Open in Orca asks Orca to show that run’s terminal', async () => {
      await until('the call', () => scenario.host.callsOf('terminalFocus').length === 1)
      assert.deepEqual(scenario.host.callsOf('terminalFocus')[0]?.params, { terminalId: 'term-11' })
    })
    await drawer(page).locator('.run-row').nth(1).getByRole('button', { name: 'Dismiss' }).focus()
    await page.keyboard.press('Enter')
    await answered(page)
    await check('dismissing it stops following it, and the rule starts its next card', async () => {
      assert.deepEqual(commandsSent(scenario).at(-1), { type: 'run.dismiss', runId: 'run-4' })
      assert.deepEqual(await rows(page), ['Security pass Done / Dismiss', 'Code review Dismissed'])
      await until('the export card to start', () =>
        scenario.board().runs.some((run) => run.id === 'run-6' && run.state === 'running')
      )
    })
    const lost = scenario.fail('board.command', 'timeout', 'Timed out.')
    await drawerButton(page, 'Dismiss').click()
    await check('a change lost on the way is said in the message', async () =>
      toast(page)
        .getByText(
          'The board did not answer in time. The change may have been made; the board was reloaded.'
        )
        .waitFor()
    )
    lost.stop()
    await page.keyboard.press('Escape')
    await check(
      'the cards’ chips follow: the export card runs, the search card is done',
      async () => {
        await until(
          'running',
          async () => (await card(page, EXPORT).locator('.card-meta').textContent()) === 'Running'
        )
        assert.equal(await card(page, SEARCH).locator('.card-meta').textContent(), 'Done')
      }
    )
  }
}
