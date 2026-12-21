import assert from 'node:assert/strict'
import type { Page } from 'playwright-core'
import type { BoardData } from '../../src/shared/types'
import type { Fixture } from './checks'
import { commandsSent } from './drag-helpers'
import { answered, columnMenuButton, dialog, inView, until } from './edit-helpers'
import { column, toast, waitForBoard } from './page-helpers'
import {
  dialogButton,
  dialogTitle,
  focusedLabel,
  field,
  fieldNote,
  openRules,
  seedAgents,
  status
} from './rule-helpers'
import { readOnlyReply, seedBoard, seededBoard } from './seed'

const OFFLINE =
  'Orca’s workspaces, projects and agents could not be listed: The board did not answer in time. Type the ids instead.'

// Tab until `name` has the focus, at most `limit` presses.
async function tabTo(page: Page, name: string, limit = 12): Promise<void> {
  for (let n = 0; n < limit; n += 1) {
    if ((await focusedLabel(page)) === name) {
      return
    }
    await page.keyboard.press('Tab')
  }
  assert.equal(await focusedLabel(page), name)
}

export const ruleKeyboardOfflineFixture: Fixture = {
  name: 'Rules by keyboard alone, with Orca’s lists offline',
  async run({ check, open }) {
    const scenario = await open({ width: 320, theme: 'dark', setUp: seedBoard }, (opening) => {
      opening.fail('board.pickTargets', 'timeout', 'Timed out.')
    })
    const { page } = scenario
    await waitForBoard(page)

    await page.locator('body').click({ position: { x: 1, y: 1 } })
    await tabTo(page, 'Todo column actions')
    await page.keyboard.press('ArrowDown')
    for (let n = 0; n < 3; n += 1) {
      await page.keyboard.press('ArrowDown')
    }
    await check('the column menu reaches Rules… by keyboard', async () =>
      assert.equal(await focusedLabel(page), 'Rules…')
    )
    await page.keyboard.press('Enter')
    await dialog(page).waitFor()
    await page.keyboard.press('Enter')
    await check('without Orca’s lists the form says so and asks for typed ids', async () => {
      await dialog(page).getByText(OFFLINE).waitFor()
      assert.equal(await field(page, 'Workspace').evaluate((element) => element.tagName), 'INPUT')
      assert.equal(await field(page, 'Agent').getAttribute('list'), null)
      assert.equal(await fieldNote(page, 'Agent'), 'The agent id, as Orca names it.')
    })
    await scenario.shot('rule-form-offline-dark-320')
    await check('at 320 by 640 the form scrolls but its buttons stay in view', async () => {
      assert.ok(
        await dialog(page).evaluate((element) => element.scrollHeight > element.clientHeight)
      )
      await inView(page, dialogButton(page, 'Add rule'))
      await inView(page, dialogButton(page, 'Cancel'))
    })
    await page.keyboard.type('Write tests')
    await page.keyboard.press('Tab')
    await page.keyboard.type('claude')
    await page.keyboard.press('Tab')
    await page.keyboard.type('Add the missing tests.')
    await page.keyboard.press('Tab')
    await check('Tab goes from the prompt to the target choice', async () =>
      assert.equal(await focusedLabel(page), 'An existing workspace, in a new terminal')
    )
    await page.keyboard.press('Tab')
    await page.keyboard.type('ws-main')
    await page.keyboard.press('Enter')
    await answered(page)
    await check('a typed workspace id is sent as typed', async () =>
      assert.deepEqual(commandsSent(scenario), [
        {
          type: 'rule.add',
          columnId: 'col-todo',
          name: 'Write tests',
          agent: 'claude',
          prompt: 'Add the missing tests.',
          target: { mode: 'existing', workspaceId: 'ws-main' },
          enabled: true
        }
      ])
    )
    await until('the focus on Add rule', async () => (await focusedLabel(page)) === 'Add rule')
    await page.keyboard.press('Enter')
    await tabTo(page, 'An existing workspace, in a new terminal')
    await page.keyboard.press('ArrowDown')
    await check('the arrow keys pick the new-workspace target', async () => {
      assert.equal(await focusedLabel(page), 'A new workspace for each card')
      assert.equal(await field(page, 'Project').evaluate((element) => element.tagName), 'INPUT')
      await field(page, 'Host (optional)').waitFor()
    })
    for (let n = 0; n < 3; n += 1) {
      await page.keyboard.press('Shift+Tab')
    }
    await check('Shift+Tab goes back to the name', async () =>
      assert.equal(await focusedLabel(page), 'Name')
    )
    await page.keyboard.type('Security pass two')
    await page.keyboard.press('Tab')
    await page.keyboard.type('codex')
    await page.keyboard.press('Tab')
    await page.keyboard.type('Look for problems.')
    await tabTo(page, 'Project')
    await page.keyboard.type('proj-app')
    await page.keyboard.press('Enter')
    await answered(page)
    await check('a typed project with no host leaves the host out', async () =>
      assert.deepEqual(Reflect.get(Object(commandsSent(scenario)[1]), 'target'), {
        mode: 'new',
        projectId: 'proj-app'
      })
    )
    await page.keyboard.press('Escape')
    await check('Escape closes the dialog; the focus is back on the column menu', async () => {
      assert.equal(await dialog(page).count(), 0)
      await until('the focus', async () => (await focusedLabel(page)) === 'Todo column actions')
    })
  }
}

export const ruleTargetsFixture: Fixture = {
  name: 'Rule targets: badge, ids Orca does not list, empty lists, limits, read-only',
  async run({ check, open }) {
    // Review's rules run in a workspace and a project Orca no longer lists. (A copy: the seed's
    // rules are shared.)
    const seeded = seededBoard()
    const board: BoardData = {
      ...seeded,
      columns: seeded.columns.map((entry) => ({
        ...entry,
        rules: entry.rules.map((rule) =>
          rule.id === 'rule-code-review'
            ? { ...rule, target: { mode: 'existing', workspaceId: 'ws-gone' } }
            : { ...rule, target: { mode: 'new', projectId: 'proj-old', hostId: 'local' } }
        )
      }))
    }
    const scenario = await open({
      width: 1100,
      setUp: (world) => {
        world.storage.seed('board', board)
        seedAgents(world.host)
      }
    })
    const { page } = scenario
    await waitForBoard(page)

    const badge = column(page, 'Review').getByRole('button', { name: '2 rules' })
    await check('the rules badge is a button out of the Tab order', async () =>
      assert.equal(await badge.getAttribute('tabindex'), '-1')
    )
    await badge.click()
    await check('the badge opens the column’s rules, its prompt and target shown', async () => {
      assert.equal(await dialogTitle(page), 'Rules of Review')
      await dialog(page).getByText('claude · In the workspace ws-gone').waitFor()
      await dialog(page).getByText('codex · In a new workspace of proj-old').waitFor()
    })
    await dialogButton(page, 'Edit Code review').click()
    await check(
      'a workspace Orca no longer lists stays picked, marked, never swapped',
      async () => {
        assert.equal(await field(page, 'Workspace').inputValue(), 'ws-gone')
        const shown = await field(page, 'Workspace').evaluate((element) =>
          element instanceof HTMLSelectElement ? element.selectedOptions[0]?.textContent : null
        )
        assert.equal(shown, 'ws-gone (not listed by Orca)')
      }
    )
    await dialogButton(page, 'Save').click()
    await answered(page)
    await check('saving it unchanged keeps the target', async () =>
      assert.deepEqual(Reflect.get(Object(commandsSent(scenario)[0]), 'target'), {
        mode: 'existing',
        workspaceId: 'ws-gone'
      })
    )
    await dialogButton(page, 'Edit Security pass').click()
    await check('so does a project, shown by its id', async () => {
      const shown = await field(page, 'Project').evaluate((element) =>
        element instanceof HTMLSelectElement ? element.selectedOptions[0]?.textContent : null
      )
      assert.equal(shown, 'proj-old (not listed by Orca)')
    })
    await dialogButton(page, 'Cancel').click()
    await page.keyboard.press('Escape')
    await check('closing gives the focus back to the badge', async () =>
      until('the focus', async () => (await focusedLabel(page)) === '2 rules')
    )

    const empty = scenario.reply('board.pickTargets', {
      workspaces: [],
      projects: [],
      agents: [],
      bots: [],
      failed: []
    })
    await openRules(page, 'Done')
    await dialogButton(page, 'Add rule').click()
    await check('an empty list from Orca asks for a typed id and says why', async () => {
      assert.equal(await field(page, 'Workspace').evaluate((element) => element.tagName), 'INPUT')
      assert.equal(await fieldNote(page, 'Workspace'), 'Orca lists no workspaces; type the id.')
    })
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    empty.stop()

    // Orca listed the projects but not the workspaces or the agents (see pick-targets.ts).
    const partial = scenario.reply('board.pickTargets', {
      workspaces: [],
      projects: [{ id: 'proj-app', name: 'app', hostId: 'local' }],
      agents: [],
      bots: [],
      failed: ['workspaces', 'agents']
    })
    await openRules(page, 'Done')
    await dialogButton(page, 'Add rule').click()
    await check('a list Orca could not give says so, apart from one it gave', async () => {
      assert.equal(
        await fieldNote(page, 'Workspace'),
        'Orca could not list workspaces; type the id.'
      )
      assert.equal(
        await fieldNote(page, 'Agent'),
        'Orca could not list its agents; type the agent id as Orca names it.'
      )
      await dialog(page).getByText('A new workspace for each card').click()
      assert.equal(await field(page, 'Project').evaluate((element) => element.tagName), 'SELECT')
      assert.equal(await fieldNote(page, 'Project'), null)
    })
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
    partial.stop()

    // Two: the development build mounts twice and asks twice.
    const loading = [scenario.hold('board.pickTargets'), scenario.hold('board.pickTargets')]
    await openRules(page, 'Done')
    await dialogButton(page, 'Add rule').click()
    await check('while Orca’s lists load, the picker waits, off', async () => {
      assert.equal(await field(page, 'Workspace').isDisabled(), true)
      assert.equal(
        await field(page, 'Workspace').locator('option').first().textContent(),
        'Loading…'
      )
    })
    loading.forEach((held) => held.release())
    await check('…and offers them once they come', () =>
      until('enabled', async () => !(await field(page, 'Workspace').isDisabled()))
    )
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')

    for (let n = 1; n <= 10; n += 1) {
      const target = { mode: 'existing', workspaceId: 'ws-main' }
      const rule = { name: `Rule ${n}`, agent: 'claude', prompt: 'Tidy up.', target }
      await scenario.request('board.command', {
        command: { type: 'rule.add', columnId: 'col-doing', ...rule }
      })
    }
    await answered(page)
    await openRules(page, 'Doing')
    const add = dialogButton(page, 'Add rule')
    await check('a column with 10 rules offers no Add rule, and says why', async () => {
      assert.equal(await add.getAttribute('aria-disabled'), 'true')
      assert.equal(await add.getAttribute('title'), 'A column holds at most 10 rules.')
    })
    await add.click({ force: true })
    await check('pressing it says so inside the dialog', async () => {
      assert.equal(await status(page).textContent(), 'A column holds at most 10 rules.')
      assert.equal(await dialogTitle(page), 'Rules of Doing')
    })
    await page.keyboard.press('Escape')
  }
}

export const rulesReadOnlyFixture: Fixture = {
  name: 'Rules on a read-only board',
  async run({ check, open }) {
    const scenario = await open({ width: 700, setUp: seedBoard }, (opening) => {
      opening.reply('board.load', readOnlyReply())
    })
    const { page } = scenario
    await waitForBoard(page)
    const badge = column(page, 'Review').getByRole('button', { name: '2 rules' })
    await check('the badge is marked off', async () =>
      assert.equal(await badge.getAttribute('aria-disabled'), 'true')
    )
    await badge.click({ force: true })
    await check('pressing it says the board is read-only and opens nothing', async () => {
      await toast(page).getByText('The board is read-only: changes are turned off.').waitFor()
      assert.equal(await dialog(page).count(), 0)
      assert.equal(await columnMenuButton(page, 'Review').getAttribute('aria-disabled'), 'true')
    })
  }
}
