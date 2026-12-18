import assert from 'node:assert/strict'
import type { Fixture } from './checks'
import { commandsSent } from './drag-helpers'
import { answered, dialog, until } from './edit-helpers'
import { waitForBoard } from './page-helpers'
import { dialogButton, field, openRules, ruleSwitch, seedAgents, status } from './rule-helpers'
import { RULES, seedBoard } from './seed'

const STALE =
  'This rule was changed elsewhere, so your unsaved edit was dropped. The form shows the rule as it is now.'

// What another panel stores for Code review: its prompt, and the agent the list shows.
const changedElsewhere = (prompt: string) => ({
  type: 'rule.update',
  ruleId: 'rule-code-review',
  name: 'Code review',
  agent: 'codex',
  prompt,
  target: RULES[0]?.target
})

const promptOfStored = (board: { columns: { rules: { id: string; prompt: string }[] }[] }) =>
  board.columns.flatMap((entry) => entry.rules).find((rule) => rule.id === 'rule-code-review')
    ?.prompt

export const staleRuleDraftFixture: Fixture = {
  name: 'A rule edit kept while the rule changed elsewhere',
  async run({ check, open }) {
    const scenario = await open({
      width: 700,
      setUp: (world) => {
        seedBoard(world)
        seedAgents(world.host)
      }
    })
    const { page } = scenario
    const loads = () => scenario.requests.filter((entry) => entry.name === 'board.load').length
    await waitForBoard(page)
    await openRules(page, 'Review')
    await dialogButton(page, 'Edit Code review').click()
    await field(page, 'Prompt').fill('My unsaved prompt.')
    await page.keyboard.press('Escape')
    await ruleSwitch(page, 'Code review').click()
    await answered(page)
    await dialogButton(page, 'Edit Code review').click()
    await check(
      'a switch flipped meanwhile keeps the draft (the form does not edit it)',
      async () => assert.equal(await field(page, 'Prompt').inputValue(), 'My unsaved prompt.')
    )
    await page.keyboard.press('Escape')

    await scenario.request('board.command', { command: changedElsewhere('Changed elsewhere.') })
    await dialog(page).getByText('codex · In the workspace main').waitFor({ timeout: 5_000 })
    await dialogButton(page, 'Edit Code review').click()
    await check('reopening drops the stale draft, says why and shows the stored rule', async () => {
      assert.equal(await field(page, 'Prompt').inputValue(), 'Changed elsewhere.')
      assert.equal(await field(page, 'Agent').inputValue(), 'codex')
      assert.equal(await status(page).textContent(), STALE)
    })

    await field(page, 'Prompt').fill('Second unsaved prompt.')
    const seen = loads()
    await scenario.request('board.command', { command: changedElsewhere('Changed again.') })
    await until('the reload', () => loads() > seen)
    await answered(page)
    await dialogButton(page, 'Save').click()
    await check(
      'Save on a rule changed while the form was open is refused, and says why',
      async () => {
        assert.equal(await status(page).textContent(), STALE)
        assert.equal(await field(page, 'Prompt').inputValue(), 'Changed again.')
        assert.equal(promptOfStored(scenario.board()), 'Changed again.')
        // Only the switch was sent; no edit of the prompt.
        assert.deepEqual(
          commandsSent(scenario).filter((command) => Reflect.has(Object(command), 'prompt')),
          []
        )
      }
    )
    await check('the form then saves as usual', async () => {
      await field(page, 'Prompt').fill('Third prompt, on the newest rule.')
      await dialogButton(page, 'Save').click()
      await until('the list', async () => (await field(page, 'Prompt').count()) === 0)
      assert.equal(promptOfStored(scenario.board()), 'Third prompt, on the newest rule.')
    })
  }
}
