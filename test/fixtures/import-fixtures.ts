import assert from 'node:assert/strict'
import type { Fixture } from './checks'
import { dialog } from './edit-helpers'
import { card, column, toast, waitForBoard } from './page-helpers'
import { dialogButton, field } from './rule-helpers'
import { readOnlyReply, seedBoard } from './seed'

const issue = (iid: number, overrides: Record<string, unknown> = {}) => ({
  iid,
  title: `Issue ${iid}: export fails`,
  description: `Text of issue ${iid}.`,
  web_url: `https://gitlab.example.com/team/tools/-/issues/${iid}`,
  references: { full: `team/tools#${iid}` },
  labels: ['bug'],
  ...overrides
})

export const importFixture: Fixture = {
  name: 'Import GitLab issues',
  async run({ check, open }) {
    const scenario = await open({ width: 700, setUp: seedBoard })
    const { page, system } = scenario
    await waitForBoard(page)

    const runsBefore = scenario.board().runs.map((each) => each.id)
    await page.getByRole('button', { name: 'Import issues' }).click()
    await dialog(page).waitFor()
    await check('the dialog opens with the search field focused and nothing listed', async () => {
      assert.equal(await dialog(page).getByRole('list').count(), 0)
      assert.equal(await page.evaluate(() => document.activeElement?.tagName), 'INPUT')
    })

    system.glabAnswers([issue(1), issue(2)])
    await field(page, 'GitLab host (optional)').fill('gitlab.example.com')
    await field(page, 'Search, or paste an issue address').fill('export')
    await dialog(page).getByRole('checkbox', { name: 'Only issues assigned to me' }).uncheck()
    await dialogButton(page, 'Search').click()
    await check('a search lists the issues with their short name and labels', async () => {
      await dialog(page).getByText('team/tools#1 · bug').waitFor()
      assert.equal(await dialog(page).getByRole('listitem').count(), 2)
      assert.deepEqual(system.glabCalls.at(-1)?.slice(0, 3), [
        'api',
        '--hostname',
        'gitlab.example.com'
      ])
    })

    await dialog(page)
      .getByRole('checkbox', { name: /Issue 2/ })
      .check()
    await check('the button counts what is picked', async () =>
      assert.equal(await dialogButton(page, 'Import 1').count(), 1)
    )
    await dialogButton(page, 'Import 1').click()
    await check('the card lands at the foot of the first column, with its short name', async () => {
      await dialog(page).waitFor({ state: 'detached' })
      await card(page, 'Issue 2: export fails').waitFor()
      assert.ok(
        (await column(page, 'Todo').textContent())?.includes('team/tools#2'),
        'the card shows where it came from'
      )
      await toast(page).getByText('Added 1 card.').waitFor()
    })
    await check('nothing was started', async () =>
      assert.deepEqual(
        scenario.board().runs.map((each) => each.id),
        runsBefore
      )
    )

    await page.getByRole('button', { name: 'Import issues' }).click()
    system.glabAnswers([issue(2), issue(3)])
    await dialogButton(page, 'Search').click()
    await check(
      'an issue that is already a card is shown ticked and cannot be picked',
      async () => {
        const taken = dialog(page).getByRole('checkbox', { name: /Issue 2/ })
        await taken.waitFor()
        assert.equal(await taken.isDisabled(), true)
        assert.equal(await taken.isChecked(), true)
      }
    )
    system.glabAnswers(new Error('GitLab refused the request: 401 Unauthorized'))
    await dialogButton(page, 'Search').click()
    await check('glab’s reason is shown when a search fails, and the dialog stays', async () => {
      await dialog(page).getByText('GitLab refused the request: 401 Unauthorized').waitFor()
      assert.equal(await dialog(page).count(), 1)
    })
    await page.keyboard.press('Escape')
    await check('Escape closes it', async () => dialog(page).waitFor({ state: 'detached' }))
  }
}

export const importReadOnlyFixture: Fixture = {
  name: 'Import is not offered on a read-only board',
  async run({ check, open }) {
    const scenario = await open({ width: 700, setUp: seedBoard }, (opening) => {
      opening.reply('board.load', readOnlyReply())
    })
    const { page } = scenario
    await waitForBoard(page)
    await check('there is no Import button', async () =>
      assert.equal(await page.getByRole('button', { name: 'Import issues' }).count(), 0)
    )
  }
}
