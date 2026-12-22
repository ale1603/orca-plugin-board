import { mkdir, readFile } from 'node:fs/promises'
import { extname, join, normalize } from 'node:path'
import { chromium, type Browser, type BrowserContext, type Page, type Route } from 'playwright-core'
import type { BoardData } from '../../src/shared/types'
import { parseBoard } from '../../src/worker/board-parse'
import { wire } from '../../src/worker/wire'
import { createFakeHost, type FakeHost } from '../fake-host'
import { createFakeOrca } from '../fake-orca'
import { createFakeSystem } from '../fake-system'
import { FakeStorage } from '../fake-storage'
import { installFrame, PUSH_EVENT, REQUEST_BINDING } from './frame-shim'
import { TOKENS, type Theme } from './tokens'

export const OUT_DIR = '.fixture-out'
const PANEL_DIR = join(OUT_DIR, 'panel')
// The panel is served from a made-up origin; every other request is refused, as in Orca.
const ORIGIN = 'http://board.fixture'
// The policy Orca sends with every frame document (plugin-isolated-frames.md).
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "media-src 'self' data: blob:",
  "connect-src 'self' data: blob:",
  "worker-src 'self' blob:",
  "frame-src 'none'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'"
].join('; ')
const TYPES: Record<string, string> = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css'
}

type Reply = { ok: true; value: unknown } | { ok: false; code: string; message: string }
type Rule = { name: string; answer: () => Promise<Reply | undefined>; once: boolean }

export type Held = { release(): void; fail(code: string, message: string): void }

export type ScenarioOptions = {
  theme?: Theme
  width?: number
  height?: number
  reducedMotion?: 'reduce' | 'no-preference'
  // Puts the page's timers on Playwright's clock (running as usual until `stopClock`).
  clock?: boolean
  // Orca's UI language (`orca.locale`) and the browser's: pins how dates are written (the README
  // images). Without one the panel is English, whatever the machine's language.
  locale?: string
  timezoneId?: string
  // Fills storage and the fake host before the worker starts.
  setUp?: (world: { storage: FakeStorage; host: FakeHost }) => void
}

export function launchChrome(): Promise<Browser> {
  return chromium.launch({ channel: 'chrome', headless: true })
}

async function serve(route: Route): Promise<void> {
  const url = new URL(route.request().url())
  if (url.origin !== ORIGIN) {
    await route.abort('blockedbyclient')
    return
  }
  const path = normalize(join(PANEL_DIR, url.pathname))
  const type = TYPES[extname(path)]
  if (!path.startsWith(normalize(PANEL_DIR)) || type === undefined) {
    await route.fulfill({ status: 404 })
    return
  }
  const headers: Record<string, string> = { 'content-type': type }
  if (type === 'text/html') {
    headers['content-security-policy'] = CSP
  }
  await route.fulfill({ status: 200, headers, body: await readFile(path) })
}

// One panel page over the real worker (`wire`, so `BoardService` with the request parsing and
// size checks Orca's requests go through) on a fake storage and the fake host. Requests from the
// page reach the worker as JSON; its posts reach the page as `board.changed` events.
export async function createScenario(browser: Browser, options: ScenarioOptions = {}) {
  const storage = new FakeStorage()
  const host = createFakeHost()
  options.setUp?.({ storage, host })
  const theme = options.theme ?? 'light'
  const context: BrowserContext = await browser.newContext({
    viewport: { width: options.width ?? 700, height: options.height ?? 640 },
    deviceScaleFactor: 2,
    reducedMotion: options.reducedMotion ?? 'no-preference',
    locale: options.locale,
    timezoneId: options.timezoneId
  })
  const page: Page = await context.newPage()
  if (options.clock) {
    await page.clock.install()
  }
  const errors: string[] = []
  page.on('console', (message) => {
    if (message.type() === 'error' || message.type() === 'warning') {
      errors.push(`console ${message.type()}: ${message.text()}`)
    }
  })
  page.on('pageerror', (error) => errors.push(`page error: ${error.message}`))

  const push = (event: string, payload: unknown): Promise<void> =>
    page
      .evaluate(
        ({ name, detail }) => void window.dispatchEvent(new CustomEvent(name, { detail })),
        {
          name: PUSH_EVENT,
          detail: { event, payload }
        }
      )
      // A post that comes before the page or after it closed has no one to reach.
      .catch(() => undefined)
  const fake = createFakeOrca({
    storage,
    host,
    onPost: (event, payload) => void push(event, payload)
  })
  const system = createFakeSystem()
  const worker = wire(fake.orca, host.port, system.port)
  const requests: { name: string; input: unknown }[] = []
  const rules: Rule[] = []

  await context.route('**/*', serve)
  await page.exposeFunction(REQUEST_BINDING, async (name: string, input: unknown) => {
    requests.push({ name, input })
    const index = rules.findIndex((rule) => rule.name === name)
    const rule = rules[index]
    if (rule) {
      if (rule.once) {
        rules.splice(index, 1)
      }
      const answer = await rule.answer()
      if (answer) {
        return answer
      }
    }
    try {
      return { ok: true, value: await fake.request(name, input) } satisfies Reply
    } catch (error) {
      const code: unknown = typeof error === 'object' && error && Reflect.get(error, 'code')
      return {
        ok: false,
        code: typeof code === 'string' ? code : 'action_failed',
        message: error instanceof Error ? error.message : String(error)
      } satisfies Reply
    }
  })
  await page.addInitScript(installFrame, {
    theme,
    tokens: TOKENS[theme],
    locale: options.locale ?? 'en',
    pushEvent: PUSH_EVENT,
    binding: REQUEST_BINDING
  })

  return {
    page,
    storage,
    host,
    // The fake `glab` and files the worker runs and reads.
    system,
    // Every request the page sent, in order, with its input as the page sent it.
    requests,
    errors,
    async open(): Promise<void> {
      await page.goto(`${ORIGIN}/panel.html`)
    },
    // The next request named `name` waits until released, or answers with the given failure.
    hold(name: string): Held {
      let settle: (reply: Reply | undefined) => void = () => {}
      const gate = new Promise<Reply | undefined>((resolve) => {
        settle = resolve
      })
      rules.push({ name, once: true, answer: () => gate })
      return {
        release: () => settle(undefined),
        fail: (code, message) => settle({ ok: false, code, message })
      }
    },
    // Every request named `name` fails with this error until `stop` is called.
    fail(name: string, code: string, message: string): { stop(): void } {
      const rule: Rule = { name, once: false, answer: async () => ({ ok: false, code, message }) }
      rules.push(rule)
      return {
        stop() {
          const index = rules.indexOf(rule)
          if (index >= 0) {
            rules.splice(index, 1)
          }
        }
      }
    },
    // Every request named `name` gets `value` instead of the worker's answer until `stop` is called.
    reply(name: string, value: unknown): { stop(): void } {
      const rule: Rule = { name, once: false, answer: async () => ({ ok: true, value }) }
      rules.push(rule)
      return { stop: () => void rules.splice(rules.indexOf(rule), 1) }
    },
    // Delivers a post to the page as if the worker had made it.
    push,
    // Asks the worker directly, as another panel would.
    request: (name: string, input?: unknown): Promise<unknown> => fake.request(name, input),
    // The worker's life, as its pushes and answers name it.
    epoch: async (): Promise<unknown> =>
      Reflect.get(Object(await fake.request('board.load')), 'epoch'),
    // The board as the worker stored it.
    board(): BoardData {
      const parsed = parseBoard(storage.values.get('board'))
      if (!parsed.ok) {
        throw new Error(`The stored board does not parse: ${parsed.error}`)
      }
      return parsed.data
    },
    // What Orca does on a theme change: new variables and class, in place, without a reload.
    async setTheme(next: Theme): Promise<void> {
      await page.evaluate(
        ({ next, tokens }) => {
          const root = document.documentElement
          root.className = next
          for (const [name, value] of Object.entries(tokens)) {
            root.style.setProperty(name, value)
          }
        },
        { next, tokens: TOKENS[next] }
      )
    },
    resize: (width: number, height = options.height ?? 640): Promise<void> =>
      page.setViewportSize({ width, height }),
    async shot(name: string): Promise<string> {
      await mkdir(OUT_DIR, { recursive: true })
      const path = join(OUT_DIR, `${name}.png`)
      await page.screenshot({ path, animations: 'disabled' })
      return path
    },
    async close(): Promise<void> {
      await context.close()
      await worker.stop()
    }
  }
}

export type Scenario = Awaited<ReturnType<typeof createScenario>>
