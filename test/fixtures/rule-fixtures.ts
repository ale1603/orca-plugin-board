import assert from 'node:assert/strict'
import type { BoardData, Rule } from '../../src/shared/types'
import type { Fixture } from './checks'
import { commandsSent } from './drag-helpers'
import { answered, dialog, inView, until } from './edit-helpers'
import { column, pageScrollsX, toast, waitForBoard } from './page-helpers'
import {
  dialogButton,
  dialogTitle,
  focusedLabel,
  field,
  fieldNote,
  openRules,
  ruleNames,
  ruleSwitch,
  seedAgents,
  status,
  THEMES,
  WIDTHS
} from './rule-helpers'
import { seedBoard } from './seed'

const rulesOf = (board: BoardData, name: string): Rule[] =>
  board.columns.find((entry) => entry.name === name)?.rules ?? []
const ruleId = (board: BoardData, name: string): string =>
  board.columns.flatMap((entry) => entry.rules).find((rule) => rule.name === name)?.id ?? ''

export const ruleEditorFixture: Fixture = {
  name: 'Rules: add, check, edit, switch and delete',
  async run({ check, open }) {
    const scenario = await open({
      width: 700,
      setUp: (world) => {
        seedBoard(world)
        seedAgents(world.host)
      }
    })
    const { page } = scenario
    await waitForBoard(page)

    await openRules(page, 'Todo')
    await check('Rules… opens the column’s rules, empty, with Add rule focused', async () => {
      assert.equal(await dialogTitle(page), 'Rules of Todo')
      await dialog(page).getByText('No rules yet.').waitFor()
      assert.equal(await focusedLabel(page), 'Add rule')
    })
    await page.keyboard.press('Enter')
    await check(
      'Add rule shows the form, the name field focused, nothing marked wrong yet',
      async () => {
        assert.equal(await dialogTitle(page), 'New rule in Todo')
        await until('the name focused', async () => (await focusedLabel(page)) === 'Name')
        assert.equal(await ruleSwitch(page, 'On: cards moved into Todo start it').isChecked(), true)
        assert.equal(await dialog(page).locator('[aria-invalid="true"]').count(), 0)
      }
    )
    await check('the agent field suggests the agents Orca lists, and takes any id', async () => {
      const list = await field(page, 'Agent').getAttribute('list')
      assert.ok(list, 'the field has a list')
      const options = await page
        .locator(`datalist#${list} option`)
        .evaluateAll((all) => all.map((option) => option.getAttribute('value')))
      assert.deepEqual(options, ['claude', 'codex'])
    })
    await check('the workspace is picked by name from Orca’s list', async () => {
      const options = await field(page, 'Workspace').locator('option').allTextContents()
      assert.deepEqual(options, ['Choose a workspace', 'main', 'check-storage'])
    })
    await page.keyboard.press('Enter')
    await check(
      'saving an empty form marks each missing field, focuses the first, sends nothing',
      async () => {
        assert.equal(await fieldNote(page, 'Name'), 'The rule name cannot be empty.')
        assert.equal(await fieldNote(page, 'Agent'), 'The agent cannot be empty.')
        assert.equal(await fieldNote(page, 'Prompt'), 'The prompt cannot be empty.')
        assert.equal(await fieldNote(page, 'Workspace'), 'The workspace cannot be empty.')
        for (const label of ['Name', 'Agent', 'Prompt', 'Workspace']) {
          assert.equal(await field(page, label).getAttribute('aria-invalid'), 'true', label)
        }
        assert.equal(await focusedLabel(page), 'Name')
        assert.equal(commandsSent(scenario).length, 0)
      }
    )
    await scenario.shot('rule-form-errors-light-700')

    await field(page, 'Name').fill('Draft notes')
    await field(page, 'Agent').fill('claude')
    await field(page, 'Prompt').fill(`  ${'x'.repeat(2001)}  `)
    await field(page, 'Workspace').selectOption({ label: 'main' })
    await dialogButton(page, 'Add rule').click()
    await check('a prompt over 2000 characters is refused before sending', async () => {
      assert.equal(
        await fieldNote(page, 'Prompt'),
        'The prompt is too long (at most 2000 characters).'
      )
      assert.equal(await dialog(page).locator('.char-count.is-over').textContent(), '2001/2000')
      assert.equal(await focusedLabel(page), 'Prompt')
      assert.equal(await field(page, 'Name').getAttribute('aria-invalid'), null)
      assert.equal(commandsSent(scenario).length, 0)
    })
    await field(page, 'Prompt').fill('Write a first draft of the notes.\nKeep it short.')
    await dialogButton(page, 'Add rule').click()
    await answered(page)
    await check('a good rule is added as typed, and the list shows it', async () => {
      assert.deepEqual(commandsSent(scenario), [
        {
          type: 'rule.add',
          columnId: 'col-todo',
          name: 'Draft notes',
          agent: 'claude',
          prompt: 'Write a first draft of the notes.\nKeep it short.',
          target: { mode: 'existing', workspaceId: 'ws-main' },
          enabled: true
        }
      ])
      assert.deepEqual(await ruleNames(page), ['Draft notes'])
      await dialog(page).getByText('claude · In the workspace main').waitFor()
      await until('the focus on Add rule', async () => (await focusedLabel(page)) === 'Add rule')
      await column(page, 'Todo').getByRole('button', { name: '1 rule' }).waitFor()
    })

    await dialogButton(page, 'Add rule').click()
    await dialog(page).getByRole('radio', { name: 'A new workspace for each card' }).check()
    await field(page, 'Name').fill('Check notes')
    await field(page, 'Agent').fill('codex')
    await field(page, 'Prompt').fill('Check the notes for missing items.')
    await field(page, 'Workspace name (optional)').fill('notes-{branch}')
    await dialogButton(page, 'Add rule').click()
    await check('a bad new-workspace target is refused field by field', async () => {
      assert.equal(await fieldNote(page, 'Project'), 'The project cannot be empty.')
      assert.equal(
        await fieldNote(page, 'Workspace name (optional)'),
        'The name template only supports {title}.'
      )
      assert.deepEqual(await field(page, 'Project').locator('option').allTextContents(), [
        'Choose a project',
        'app'
      ])
      assert.equal(await focusedLabel(page), 'Project')
      assert.equal(commandsSent(scenario).length, 1)
    })
    await field(page, 'Project').selectOption({ label: 'app' })
    await field(page, 'Workspace name (optional)').fill('notes-{title}')
    for (const theme of THEMES) {
      await scenario.setTheme(theme)
      for (const width of WIDTHS) {
        await scenario.resize(width)
        await scenario.shot(`rule-form-${theme}-${width}`)
        await check(`${theme} ${width}px: the form fits, its buttons in view`, async () => {
          assert.equal(await pageScrollsX(page), false)
          await inView(page, dialogButton(page, 'Add rule'))
        })
      }
    }
    await scenario.setTheme('light')
    await scenario.resize(700)
    await dialogButton(page, 'Add rule').click()
    await answered(page)
    await check('the picked project brings its host into the target', async () =>
      assert.deepEqual(commandsSent(scenario)[1], {
        type: 'rule.add',
        columnId: 'col-todo',
        name: 'Check notes',
        agent: 'codex',
        prompt: 'Check the notes for missing items.',
        target: {
          mode: 'new',
          projectId: 'proj-app',
          hostId: 'local',
          nameTemplate: 'notes-{title}'
        },
        enabled: true
      })
    )

    for (const theme of THEMES) {
      await scenario.setTheme(theme)
      for (const width of WIDTHS) {
        await scenario.resize(width)
        await scenario.shot(`rules-list-${theme}-${width}`)
        await check(
          `${theme} ${width}px: the rules dialog fits and the page never scrolls sideways`,
          async () => {
            assert.equal(await pageScrollsX(page), false)
            const box = await dialog(page).boundingBox()
            assert.ok(box && box.x >= 0 && box.x + box.width <= width, JSON.stringify(box))
          }
        )
      }
    }
    await scenario.setTheme('light')
    await scenario.resize(700)

    await dialogButton(page, 'Edit Draft notes').click()
    await check('Edit fills the form with the rule as stored', async () => {
      assert.equal(await dialogTitle(page), 'Edit Draft notes')
      assert.equal(await field(page, 'Name').inputValue(), 'Draft notes')
      assert.equal(await field(page, 'Workspace').inputValue(), 'ws-main')
      assert.equal(await dialog(page).getByRole('switch').count(), 0)
    })
    await field(page, 'Name').fill('Draft the notes')
    await page.keyboard.press('Enter')
    await answered(page)
    await check('Save sends an update without the switch and goes back to the rule', async () => {
      assert.deepEqual(commandsSent(scenario)[2], {
        type: 'rule.update',
        ruleId: ruleId(scenario.board(), 'Draft the notes'),
        name: 'Draft the notes',
        agent: 'claude',
        prompt: 'Write a first draft of the notes.\nKeep it short.',
        target: { mode: 'existing', workspaceId: 'ws-main' }
      })
      await until(
        'the focus on its edit button',
        async () => (await focusedLabel(page)) === 'Edit Draft the notes'
      )
    })

    await ruleSwitch(page, 'Draft the notes').click()
    await answered(page)
    await check('the switch turns the rule off, and the badge says so', async () => {
      assert.equal(rulesOf(scenario.board(), 'Todo')[0]?.enabled, false)
      assert.equal(await ruleSwitch(page, 'Draft the notes').isChecked(), false)
      await column(page, 'Todo').getByRole('button', { name: '2 rules, 1 off' }).waitFor()
    })

    await dialogButton(page, 'Edit Check notes').click()
    await field(page, 'Name').fill('draft the NOTES')
    await dialogButton(page, 'Save').click()
    await answered(page)
    await check('a refusal shows inside the dialog, and the form keeps the text', async () => {
      assert.equal(
        await status(page).textContent(),
        'This column already has a rule with that name.'
      )
      assert.equal(await field(page, 'Name').inputValue(), 'draft the NOTES')
      await toast(page).getByText('This column already has a rule with that name.').waitFor()
    })
    await scenario.shot('rule-form-refused-light-700')
    await dialogButton(page, 'Cancel').click()
    await check('Cancel drops the edit and clears the refusal', async () => {
      assert.equal(await dialogTitle(page), 'Rules of Todo')
      assert.equal(await status(page).textContent(), '')
      assert.deepEqual(await ruleNames(page), ['Draft the notes', 'Check notes'])
    })

    await dialogButton(page, 'Add rule').click()
    await field(page, 'Name').fill('Half typed')
    await field(page, 'Prompt').fill('A long prompt that must not be lost.')
    await page.keyboard.press('Escape')
    await check('Escape in the form goes back to the list, the dialog stays', async () =>
      assert.equal(await dialogTitle(page), 'Rules of Todo')
    )
    await dialogButton(page, 'Add rule').click()
    await check('…and what was typed is still there when the form opens again', async () => {
      assert.equal(await field(page, 'Name').inputValue(), 'Half typed')
      assert.equal(await field(page, 'Prompt').inputValue(), 'A long prompt that must not be lost.')
    })
    await dialogButton(page, 'Cancel').click()
    await dialogButton(page, 'Add rule').click()
    await check('Cancel throws the draft away', async () =>
      assert.equal(await field(page, 'Name').inputValue(), '')
    )
    await dialogButton(page, 'Cancel').click()

    const checkId = ruleId(scenario.board(), 'Check notes')
    await dialogButton(page, 'Delete Check notes').click()
    await check('Delete asks in the row, Cancel focused', async () => {
      await dialog(page).getByRole('group', { name: 'Delete Check notes?' }).waitFor()
      assert.equal(await focusedLabel(page), 'Cancel')
    })
    await page.keyboard.press('Escape')
    await check('Escape cancels only the question', async () => {
      assert.equal(await dialog(page).getByRole('group').count(), 0)
      await until(
        'the focus back on Delete',
        async () => (await focusedLabel(page)) === 'Delete Check notes'
      )
      assert.equal(await dialog(page).count(), 1)
    })
    await page.keyboard.press('Enter')
    await dialog(page)
      .getByRole('group')
      .getByRole('button', { name: 'Delete', exact: true })
      .click()
    await answered(page)
    await check('the rule is deleted and the focus goes to the rule before it', async () => {
      assert.deepEqual(commandsSent(scenario).at(-1), { type: 'rule.delete', ruleId: checkId })
      assert.deepEqual(await ruleNames(page), ['Draft the notes'])
      await until(
        'the focus on the edit button before',
        async () => (await focusedLabel(page)) === 'Edit Draft the notes'
      )
    })
    await page.keyboard.press('Escape')
    await check('Escape closes the dialog and the focus goes back to the column menu', async () => {
      assert.equal(await dialog(page).count(), 0)
      await until(
        'the focus back',
        async () => (await focusedLabel(page)) === 'Todo column actions'
      )
    })
  }
}
