import assert from 'node:assert/strict'
import { newerVersion } from '../../src/worker/board-store'
import { HostError } from '../../src/worker/host-port'
import { unverifiedRuns } from '../../src/worker/notices'
import type { Fixture } from './checks'
import { commandsSent } from './drag-helpers'
import { quickAddButton, quickAddField, until } from './edit-helpers'
import { card, column, columnsList, notices, toast, waitForBoard } from './page-helpers'
import { loadReply, orphanRun, seedBoard, seededBoard } from './seed'

const COLUMN_NAMES = ['Todo', 'Doing', 'Review', 'Done']

export const emptyBoardFixture: Fixture = {
  name: 'Empty board (first start)',
  async run({ check, open }) {
    const scenario = await open({ width: 320 })
    await waitForBoard(scenario.page)
    await check('every column is listed, empty, with a count of zero', async () => {
      for (const name of COLUMN_NAMES) {
        await column(scenario.page, name).getByText('No cards').waitFor()
        assert.equal(await column(scenario.page, name).locator('.column-count').textContent(), '0')
      }
    })
    await scenario.shot('empty-light-320')
    await scenario.setTheme('dark')
    await scenario.resize(700)
    await scenario.shot('empty-dark-700')
  }
}

export const noticesFixture: Fixture = {
  name: 'Notices from the worker',
  async run({ check, open }) {
    const scenario = await open({
      width: 320,
      setUp(world) {
        seedBoard(world)
        const data = seededBoard()
        world.storage.seed('board', { ...data, runs: [...data.runs, orphanRun()] })
        world.host.failNext('workspaceList', new HostError('unavailable', 'Orca is busy.'))
      }
    })
    const { page } = scenario
    const dismissals = () =>
      scenario.requests
        .filter((entry) => entry.name === 'board.notices.dismiss')
        .map((entry) => entry.input)
    await waitForBoard(page)
    const banner = notices(page)
    await check('both notices are shown above the board', async () => {
      await banner.getByText('A queued run was dropped').waitFor()
      await banner.getByText(unverifiedRuns()).waitFor()
    })
    await scenario.shot('notices-light-320')
    await scenario.setTheme('dark')
    await scenario.resize(700)
    await scenario.shot('notices-dark-700')
    await check('a dismissed notice goes and the other stays', async () => {
      await banner.getByRole('button', { name: 'Dismiss notice' }).first().click()
      await banner.getByText('A queued run was dropped').waitFor({ state: 'detached' })
      await banner.getByText(unverifiedRuns()).waitFor()
    })
    await check(
      'the worker is told once, so the notice stays gone when the page opens again',
      async () => {
        await until('the dismissal', () => dismissals().length > 0)
        assert.equal(dismissals().length, 1)
        assert.match(
          String(Reflect.get(Object(dismissals()[0]), 'notice')),
          /^A queued run was dropped/
        )
        await page.reload()
        await waitForBoard(page)
        await banner.getByText(unverifiedRuns()).waitFor()
        assert.equal(await banner.getByText('A queued run was dropped').count(), 0)
      }
    )
    await check('dismissing the last notice removes the banner and keeps the board', async () => {
      await banner.getByRole('button', { name: 'Dismiss notice' }).click()
      await banner.waitFor({ state: 'detached' })
      await columnsList(page).waitFor()
    })
  }
}

export const newerVersionFixture: Fixture = {
  name: 'Board saved by a newer version',
  async run({ check, open }) {
    const scenario = await open({
      width: 320,
      setUp: ({ storage }) => void storage.seed('board', { ...seededBoard(), version: 2 })
    })
    const { page } = scenario
    await check('no board is shown, only what happened and what to do', async () => {
      await page.getByRole('heading', { name: 'Update the plugin to open this board' }).waitFor()
      await page.getByText(newerVersion()).waitFor()
      assert.equal(await columnsList(page).count(), 0)
      assert.equal(await page.getByRole('searchbox').count(), 0)
      assert.equal(await page.getByRole('button').count(), 0)
    })
    await scenario.shot('newer-version-light-320')
    await scenario.setTheme('dark')
    await scenario.shot('newer-version-dark-320')
    await scenario.resize(700)
    await scenario.shot('newer-version-dark-700')
    await scenario.setTheme('light')
    await scenario.shot('newer-version-light-700')
    await check(
      'nothing can be written: shortcuts send nothing and storage is untouched',
      async () => {
        await page.keyboard.press('n')
        await page.keyboard.press('Control+f')
        await page.waitForTimeout(300)
        assert.deepEqual(
          scenario.requests.filter((entry) => entry.name !== 'board.load'),
          []
        )
        assert.equal(scenario.storage.writes().length, 0)
        assert.equal(Reflect.get(Object(scenario.storage.values.get('board')), 'version'), 2)
      }
    )
  }
}

// The worker started again (Orca restarted it) and found the board damaged, so it began a fresh
// one: a lower revision, under a new epoch.
export const workerRestartFixture: Fixture = {
  name: 'A worker that started again',
  async run({ check, open }) {
    const scenario = await open({ setUp: seedBoard })
    const { page } = scenario
    await waitForBoard(page)
    const seeded = seededBoard()
    const fresh = {
      ...seeded,
      revision: 1,
      columns: [...seeded.columns.slice(0, 1), { id: 'col-later', name: 'Later', rules: [] }],
      cards: seeded.cards.slice(0, 1).map((entry) => ({ ...entry, title: 'Started again' })),
      runs: []
    }
    const restarted = scenario.reply('board.load', loadReply(fresh, { epoch: 'epoch-restarted' }))
    await scenario.push('board.changed', { epoch: 'epoch-restarted', revision: 1 })
    await check('its push is heard and its board shown, though its revision is lower', async () => {
      await card(page, 'Started again').waitFor({ timeout: 5_000 })
      await column(page, 'Later').waitFor()
      assert.equal(await card(page, 'Fix flaky login test').count(), 0)
    })
    restarted.stop()

    // The worker answering now is yet another one (the scenario's own), with no Later column.
    await quickAddButton(page, 'Later').click()
    await quickAddField(page, 'Later').fill('Plan the demo')
    await page.keyboard.press('Enter')
    await check(
      "a reply from another worker life is not taken; that worker's board is loaded",
      async () => {
        await toast(page).getByText('Column not found.').waitFor()
        await card(page, 'Fix flaky login test').waitFor({ timeout: 5_000 })
        assert.equal(await column(page, 'Later').count(), 0)
        assert.equal(await card(page, 'Started again').count(), 0)
        assert.equal(commandsSent(scenario).length, 1)
      }
    )
  }
}

export const damagedFixture: Fixture = {
  name: 'Damaged board replaced',
  async run({ check, open }) {
    const scenario = await open({
      setUp: ({ storage }) =>
        void storage.seed('board', {
          version: 1,
          revision: 3,
          columns: 'none',
          cards: [],
          runs: []
        })
    })
    await waitForBoard(scenario.page)
    await check('the notice says the board was damaged and where the copy is', () =>
      notices(scenario.page)
        .getByText(/damaged.*A copy is kept under "board\.corrupt-/)
        .waitFor()
    )
  }
}

export const loadingFixture: Fixture = {
  name: 'Loading',
  async run({ check, open }) {
    let release = () => {}
    const scenario = await open({ width: 320, setUp: seedBoard }, (opening) => {
      release = opening.hold('board.load').release
    })
    const { page } = scenario
    await check('a busy board is announced while the first load is on its way', async () => {
      await page.locator('main[aria-busy="true"]').waitFor()
      await page.getByRole('status').getByText('Loading the board…').waitFor({ state: 'attached' })
    })
    await page.waitForTimeout(600)
    await scenario.shot('loading-light-320')
    await scenario.setTheme('dark')
    await scenario.shot('loading-dark-320')
    release()
    await check('the board replaces it once the worker answers', () => waitForBoard(page))
  }
}

export const firstLoadFailsFixture: Fixture = {
  name: 'First load fails',
  async run({ check, open }) {
    let stop = () => {}
    const scenario = await open({ width: 320, setUp: seedBoard }, (opening) => {
      stop = opening.fail('board.load', 'unavailable', 'The worker did not start.').stop
    })
    const { page } = scenario
    await check('the error says what happened and offers to try again', async () => {
      await page.getByRole('heading', { name: 'The board could not be loaded' }).waitFor()
      await page.getByText('The board could not start. Reopen the panel to try again.').waitFor()
    })
    await scenario.shot('error-light-320')
    await scenario.setTheme('dark')
    await scenario.shot('error-dark-320')
    stop()
    await check('Try again loads the board', async () => {
      await page.getByRole('button', { name: 'Try again' }).click()
      await waitForBoard(page)
    })

    let pass = () => {}
    const pushed = await open({ width: 320, setUp: seedBoard }, (opening) => {
      pass = opening.fail('board.load', 'unavailable', 'The worker did not start.').stop
    })
    await pushed.page.getByRole('heading', { name: 'The board could not be loaded' }).waitFor()
    pass()
    await pushed.request('board.command', {
      command: { type: 'card.add', columnId: 'col-done', title: 'Ship the beta' }
    })
    await check('a board loaded after a push leaves no first-load error over it', async () => {
      await waitForBoard(pushed.page)
      await pushed.page.getByText('Ship the beta').waitFor()
      assert.equal(await pushed.page.getByText('The board could not start').count(), 0)
    })

    // The worker itself cannot read the saved board: no empty columns that look like lost cards.
    const locked = await open({
      width: 320,
      setUp(world) {
        seedBoard(world)
        world.storage.failReads()
      }
    })
    await check(
      'a saved board the worker cannot read gives its reason, and no columns',
      async () => {
        await locked.page.getByRole('heading', { name: 'The board could not be loaded' }).waitFor()
        await locked.page.getByText('Could not read the saved board. Try again.').waitFor()
        assert.equal(await columnsList(locked.page).count(), 0)
      }
    )
    locked.storage.failWhen = () => false
    await check('Try again shows the board once it can be read', async () => {
      await locked.page.getByRole('button', { name: 'Try again' }).click()
      await waitForBoard(locked.page)
      await card(locked.page, 'Fix flaky login test').waitFor()
    })
  }
}

export const reloadFailsFixture: Fixture = {
  name: 'A reload fails while the board is shown',
  async run({ check, open }) {
    const scenario = await open({ setUp: seedBoard })
    const { page } = scenario
    await waitForBoard(page)
    const failure = scenario.fail('board.load', 'timeout', 'Timed out.')
    await scenario.request('board.command', {
      command: { type: 'card.add', columnId: 'col-done', title: 'Ship the beta' }
    })
    const banner = notices(page)
    await check('the board stays and the banner says the reload failed', async () => {
      await banner
        .getByText('The board could not be reloaded. The board did not answer in time.')
        .waitFor()
      await columnsList(page).waitFor()
    })
    await scenario.shot('reload-failed-light-700')
    failure.stop()
    await check('the error can be dismissed', async () => {
      await banner.getByRole('button', { name: 'Dismiss error' }).click()
      await banner.waitFor({ state: 'detached' })
    })
  }
}
