import type { Browser } from 'playwright-core'
import { createScenario, type Scenario, type ScenarioOptions } from './harness'

export type Check = (label: string, body: () => unknown) => Promise<void>

export type FixtureContext = {
  check: Check
  // Opens a panel page; the runner closes it after the fixture and fails the fixture if the page
  // logged an error or a warning.
  open(options?: ScenarioOptions, prepare?: (scenario: Scenario) => void): Promise<Scenario>
}

export type Fixture = { name: string; run(context: FixtureContext): Promise<void> }

const describe = (error: unknown): string =>
  error instanceof Error ? (error.stack ?? error.message) : String(error)

// Runs each fixture's checks in order, printing one line per check. A failed check does not stop
// the next one. Returns the number of failures.
export async function runFixtures(browser: Browser, fixtures: Fixture[]): Promise<number> {
  let passed = 0
  let failed = 0
  const record = (label: string, error?: unknown): void => {
    if (error === undefined) {
      passed += 1
      console.log(`  ok   ${label}`)
    } else {
      failed += 1
      console.log(`  FAIL ${label}\n${describe(error).replace(/^/gm, '       ')}`)
    }
  }

  for (const fixture of fixtures) {
    console.log(fixture.name)
    const opened: Scenario[] = []
    const context: FixtureContext = {
      async check(label, body) {
        try {
          await body()
          record(label)
        } catch (error) {
          record(label, error)
        }
      },
      async open(options, prepare) {
        const scenario = await createScenario(browser, options)
        opened.push(scenario)
        prepare?.(scenario)
        await scenario.open()
        return scenario
      }
    }
    try {
      await fixture.run(context)
    } catch (error) {
      record(`${fixture.name} stopped`, error)
    }
    for (const scenario of opened) {
      await scenario.close()
      record(
        'no console errors, warnings or page errors',
        scenario.errors.length === 0 ? undefined : new Error(scenario.errors.join('\n'))
      )
    }
  }
  console.log(`\n${passed} passed, ${failed} failed`)
  return failed
}
