import assert from 'node:assert/strict'
import type { BoardData, Card, Rule } from '../../src/shared/types'
import { HostError } from '../../src/worker/host-port'
import { statusEvent } from '../fake-host'
import type { FakeStorage } from '../fake-storage'
import type { Fixture } from './checks'
import { until } from './edit-helpers'
import type { Scenario } from './harness'
import { card, pageScrollsX, waitForBoard } from './page-helpers'
import { seedAgents, THEMES, WIDTHS } from './rule-helpers'

const T = 1_700_000_000_000

const TITLES = [
  'Write the release notes',
  'Fix flaky login test',
  'Update the install guide',
  'Draft the onboarding checklist',
  'Clean up unused feature flags',
  'Speed up the search index',
  'Document the storage limits'
]

const rule = (id: string, name: string): Rule => ({
  id,
  name,
  enabled: true,
  agent: 'claude',
  prompt: `${name}: do what the card says.`,
  target: { mode: 'existing', workspaceId: 'ws-main' }
})

// Seven cards in Todo and one rule in each of Doing, Review and Done, so runs of three rules can
// be in flight at once. Card 3 is already in Review with a run that ended with no outcome: Orca
// ignores that kind of end in the first seconds after a launch, so a test cannot make one.
function runBoard(storage: FakeStorage): void {
  const cards: Card[] = TITLES.map((title, n) => ({
    id: `card-${n + 1}`,
    title,
    columnId: n === 2 ? 'col-review' : 'col-todo',
    moveSeq: 1,
    createdAt: T,
    updatedAt: T
  }))
  storage.seed('board', {
    version: 1,
    revision: 1,
    columns: [
      { id: 'col-todo', name: 'Todo', rules: [] },
      { id: 'col-doing', name: 'Doing', rules: [rule('rule-start', 'Start work')] },
      { id: 'col-review', name: 'Review', rules: [rule('rule-review', 'Code review')] },
      { id: 'col-done', name: 'Done', rules: [rule('rule-close', 'Close out')] }
    ],
    cards,
    runs: [
      {
        id: 'run-unknown',
        key: 'card-3:1:rule-review:0',
        cardId: 'card-3',
        columnId: 'col-review',
        ruleId: 'rule-review',
        moveSeq: 1,
        attempt: 0,
        state: 'unknown',
        message: 'The agent finished, but Orca did not say whether it succeeded.',
        createdAt: T,
        updatedAt: T
      }
    ]
  } satisfies BoardData)
}

// Moves a card as another panel would; its runs then reach this page through pushes only.
async function moveCard(scenario: Scenario, cardId: string, toColumnId: string): Promise<void> {
  const toIndex = scenario.board().cards.filter((entry) => entry.columnId === toColumnId).length
  await scenario.request('board.command', {
    command: { type: 'card.move', cardId, toColumnId, toIndex }
  })
}

const terminalOf = (scenario: Scenario, cardId: string): string =>
  scenario.board().runs.findLast((run) => run.cardId === cardId)?.terminalId ?? ''

let clock = Date.now()
function report(
  scenario: Scenario,
  cardId: string,
  state: 'working' | 'blocked' | 'done',
  outcome?: 'success' | 'failure'
): void {
  clock += 1
  const terminalId = terminalOf(scenario, cardId)
  scenario.host.emitStatus(
    statusEvent({ state, receivedAt: clock, terminalId, workspaceId: 'ws-main', outcome })
  )
}

const chip = (scenario: Scenario, title: string) => card(scenario.page, title).locator('.card-meta')

async function chipShows(scenario: Scenario, title: string, label: string): Promise<void> {
  await until(
    `${title}: ${label}`,
    async () => (await chip(scenario, title).textContent()) === label
  )
}

const news = (scenario: Scenario): Promise<string | null> =>
  scenario.page.locator('.app > p[aria-live]').textContent()

export const runChipsFixture: Fixture = {
  name: 'Run chips follow the runs the worker pushes',
  async run({ check, open }) {
    const scenario = await open({
      width: 1100,
      setUp: ({ storage, host }) => {
        runBoard(storage)
        seedAgents(host)
      }
    })
    const { page } = scenario
    await waitForBoard(page)
    const [a, b, c, d, e, f, g] = TITLES.map((_, n) => `card-${n + 1}`)
    const title = (id: string | undefined): string => TITLES[Number(id?.slice(5)) - 1] ?? ''

    const launch = scenario.host.holdNext('agentLaunch')
    await moveCard(scenario, a ?? '', 'col-doing')
    await check('a run Orca is starting shows Launching, explained', async () => {
      await chipShows(scenario, title(a), 'Launching')
      assert.equal(
        await chip(scenario, title(a)).getAttribute('title'),
        'Start work: Launching. Asking Orca to start the agent.'
      )
      const describedBy = (await card(page, title(a)).getAttribute('aria-describedby')) ?? ''
      const text = await page.evaluate(
        (ids) =>
          ids
            .split(' ')
            .map((id) => document.getElementById(id)?.textContent)
            .join(' | '),
        describedBy
      )
      assert.match(
        text,
        /^Start work: Launching\. Asking Orca to start the agent\. \| To move the card, press Space/
      )
    })
    await moveCard(scenario, b ?? '', 'col-doing')
    await check('a run waiting for its rule shows Queued', () =>
      chipShows(scenario, title(b), 'Queued')
    )
    launch.release()
    await check('once Orca answers the run shows Running, and the news says so', async () => {
      await chipShows(scenario, title(a), 'Running')
      assert.match(
        (await chip(scenario, title(a)).getAttribute('title')) ?? '',
        /^Start work: Running\. The agent was started\. This changes when Orca reports on it; if it stays after the agent is done, dismiss it\.$/
      )
      await until(
        'the news',
        async () => (await news(scenario)) === 'Write the release notes: Start work, Running.'
      )
    })
    report(scenario, a ?? '', 'blocked')
    await check('an agent that waits for the person shows Needs you', async () => {
      await chipShows(scenario, title(a), 'Needs you')
      await until(
        'the news',
        async () => (await news(scenario)) === 'Write the release notes: Start work, Needs you.'
      )
    })
    report(scenario, a ?? '', 'done', 'success')
    await check('a success shows Done, and the queued card starts', async () => {
      await chipShows(scenario, title(a), 'Done')
      await chipShows(scenario, title(b), 'Running')
    })
    report(scenario, b ?? '', 'done', 'failure')
    await check('a failure shows Failed with the worker’s reason', async () => {
      await chipShows(scenario, title(b), 'Failed')
      assert.match(
        (await chip(scenario, title(b)).getAttribute('title')) ?? '',
        /^Start work: Failed\. /
      )
    })
    await check('an end Orca gave no outcome for shows Unknown', () =>
      chipShows(scenario, title(c), 'No result')
    )

    await moveCard(scenario, d ?? '', 'col-done')
    await chipShows(scenario, title(d), 'Running')
    report(scenario, d ?? '', 'blocked')
    await moveCard(scenario, e ?? '', 'col-review')
    await moveCard(scenario, f ?? '', 'col-review')
    // e must reach Orca before the hold, or the hold would catch its launch instead of g's.
    await chipShows(scenario, title(e), 'Running')
    report(scenario, e ?? '', 'done')
    await check('a done with no outcome right after a launch leaves the run Running', async () => {
      await page.waitForTimeout(500)
      await chipShows(scenario, title(e), 'Running')
    })
    const held = scenario.host.holdNext('agentLaunch')
    await moveCard(scenario, g ?? '', 'col-doing')
    await check('every state has its own chip, side by side', async () => {
      const want: Record<string, string> = {
        [title(a)]: 'Done',
        [title(b)]: 'Failed',
        [title(c)]: 'No result',
        [title(d)]: 'Needs you',
        [title(e)]: 'Running',
        [title(f)]: 'Queued',
        [title(g)]: 'Launching'
      }
      for (const [name, label] of Object.entries(want)) {
        await chipShows(scenario, name, label)
      }
      const classes = await page
        .locator('.run-chip')
        .evaluateAll((all) => [...new Set(all.map((element) => element.className))].sort())
      assert.equal(classes.length, 7, classes.join(', '))
    })
    for (const theme of THEMES) {
      await scenario.setTheme(theme)
      for (const width of WIDTHS) {
        await scenario.resize(width)
        await scenario.shot(`run-chips-${theme}-${width}`)
        await check(`${theme} ${width}px: chips fit their cards`, async () => {
          assert.equal(await pageScrollsX(page), false)
          const over = await page
            .locator('.card')
            .evaluateAll(
              (all) => all.filter((element) => element.scrollWidth > element.clientWidth + 1).length
            )
          assert.equal(over, 0)
        })
      }
    }
    held.release()
  }
}

export const runNewsTwiceFixture: Fixture = {
  name: 'The same run news twice is read out twice',
  async run({ check, open }) {
    const scenario = await open({
      width: 700,
      setUp: ({ storage, host }) => {
        runBoard(storage)
        seedAgents(host)
      }
    })
    const { page } = scenario
    await waitForBoard(page)
    const title = TITLES[0] ?? ''
    const said = `${title}: Start work, Failed.`
    // Held until the page shows the run launching, so the page sees it change to Failed (news
    // is a change between two boards the page has shown).
    async function refusedLaunch(start: () => Promise<unknown>): Promise<void> {
      const launch = scenario.host.holdNext('agentLaunch')
      await start()
      await chipShows(scenario, title, 'Launching')
      launch.fail(new HostError('rate_limited', 'Too many launches.'))
      await chipShows(scenario, title, 'Failed')
    }
    await refusedLaunch(() => moveCard(scenario, 'card-1', 'col-doing'))
    await check('a launch Orca refuses is news', () =>
      until('the news', async () => (await news(scenario)) === said)
    )
    const first = await page.locator('.app > p[aria-live] > span').elementHandle()
    const runId = scenario.board().runs.find((run) => run.cardId === 'card-1')?.id
    await refusedLaunch(() =>
      scenario.request('board.command', { command: { type: 'run.retry', runId } })
    )
    await check('a retry refused the same way is news again: the words are new nodes', async () => {
      await until('new words', async () => !(await first?.evaluate((node) => node.isConnected)))
      assert.equal(await news(scenario), said)
    })
  }
}
