import type { FrameOrca } from '../../src/panel/orca-bridge'
import type { Theme } from './tokens'

// The event the harness dispatches in the page for each worker post.
export const PUSH_EVENT = 'fixture-push'
// The function the harness exposes to the page for each `plugin.request`.
export const REQUEST_BINDING = '__fixtureRequest'

export type ShimInput = {
  theme: Theme
  tokens: Record<string, string>
  // Orca's UI language, as `orca.locale` gives it.
  locale: string
  pushEvent: string
  binding: string
}

// Runs in the page before the panel's script, as Orca's frame shell does: puts the theme class
// and variables on <html> and defines `window.orca`. Playwright sends this function as source,
// so it may use nothing from outside its body.
export function installFrame({ theme, tokens, locale, pushEvent, binding }: ShimInput): void {
  const paint = (root: HTMLElement): void => {
    root.className = theme
    for (const [name, value] of Object.entries(tokens)) {
      root.style.setProperty(name, value)
    }
  }
  // An init script can run before <html> is parsed; it is painted as soon as it exists.
  if (document.documentElement) {
    paint(document.documentElement)
  } else {
    new MutationObserver((_, observer) => {
      if (document.documentElement) {
        observer.disconnect()
        paint(document.documentElement)
      }
    }).observe(document, { childList: true })
  }

  const failure = (code: string, message: string): Error =>
    Object.assign(new Error(message), { code })

  // Playwright drops a binding call made while the page unloads, but Orca's frame shell gets what
  // an unloading frame sends. So a request sent during a real `pagehide` is kept in this tab's
  // sessionStorage, and the next page of the tab sends it before the panel starts.
  const UNSENT = 'fixture-unsent'
  let leaving = false
  window.addEventListener('pagehide', (event) => {
    leaving = event.isTrusted
  })
  const kept: unknown = JSON.parse(sessionStorage.getItem(UNSENT) ?? '[]')
  sessionStorage.removeItem(UNSENT)
  const relayNow: unknown = Reflect.get(window, binding)
  if (Array.isArray(kept) && typeof relayNow === 'function') {
    for (const entry of kept) {
      relayNow(Reflect.get(Object(entry), 'name'), Reflect.get(Object(entry), 'input'))
    }
  }

  const frame: FrameOrca = {
    locale,
    plugin: {
      request(name, input, options) {
        if (leaving) {
          const list: unknown = JSON.parse(sessionStorage.getItem(UNSENT) ?? '[]')
          sessionStorage.setItem(
            UNSENT,
            JSON.stringify([...(Array.isArray(list) ? list : []), { name, input }])
          )
          // The page is gone before any answer.
          return new Promise(() => undefined)
        }
        return new Promise((resolve, reject) => {
          // Exposed by Playwright; it answers `{ ok, value }` or `{ ok: false, code, message }`,
          // because a rejection across the binding would lose `code`.
          const relay: unknown = Reflect.get(window, binding)
          if (typeof relay !== 'function') {
            reject(failure('unavailable', 'The fixture harness is not connected.'))
            return
          }
          const timer = setTimeout(
            () => reject(failure('timeout', `${name} timed out.`)),
            options?.timeoutMs ?? 30_000
          )
          const field = (from: unknown, key: string): unknown =>
            typeof from === 'object' && from !== null ? Reflect.get(from, key) : undefined
          Promise.resolve(relay(name, input)).then(
            (reply: unknown) => {
              clearTimeout(timer)
              if (field(reply, 'ok') === true && typeof reply === 'object' && reply !== null) {
                // The worker's answer, as Orca hands it over: typed by the protocol, not checked.
                resolve(Reflect.get(reply, 'value'))
                return
              }
              const code = field(reply, 'code')
              const message = field(reply, 'message')
              reject(
                failure(
                  typeof code === 'string' ? code : 'action_failed',
                  typeof message === 'string' ? message : 'The harness gave no reason.'
                )
              )
            },
            (error: unknown) => {
              clearTimeout(timer)
              reject(failure('action_failed', String(error)))
            }
          )
        })
      },
      on(event, handler) {
        const listener = (message: Event) => {
          const detail: unknown = message instanceof CustomEvent ? message.detail : undefined
          if (
            typeof detail === 'object' &&
            detail !== null &&
            Reflect.get(detail, 'event') === event
          ) {
            // The worker's post, as Orca hands it over: typed by the protocol, not checked.
            handler(Reflect.get(detail, 'payload'))
          }
        }
        window.addEventListener(pushEvent, listener)
        return { dispose: () => window.removeEventListener(pushEvent, listener) }
      }
    }
  }
  globalThis.orca = Object.freeze(frame)
}
