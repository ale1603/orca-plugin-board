// The board's interface text, in English (the default) and Spanish. The panel reads Orca's
// language from `orca.locale`; the worker has none, so the panel reports it with `board.load`.
// A language is picked once per page, not followed live: Orca has no event for a change.

import { enCore } from './messages/en-core'
import { enPanel } from './messages/en-panel'
import { enRules } from './messages/en-rules'
import { esCore } from './messages/es-core'
import { esPanel } from './messages/es-panel'
import { esRules } from './messages/es-rules'

export type Lang = 'en' | 'es'
export type Vars = Record<string, string | number>

const en = { ...enCore, ...enPanel, ...enRules }
export type MessageKey = keyof typeof en

const es: Record<MessageKey, string> = { ...esCore, ...esPanel, ...esRules }

export const MESSAGES: Record<Lang, Record<MessageKey, string>> = { en, es }

// `es`, `es-ES`, `es_AR.UTF-8`, `es-419`… are Spanish; every other locale gets English.
export function resolveLang(locale: unknown): Lang {
  return typeof locale === 'string' && /^es(?:[-_.@]|$)/i.test(locale.trim()) ? 'es' : 'en'
}

let current: Lang = 'en'

export function lang(): Lang {
  return current
}

export function setLang(next: Lang): void {
  current = next
}

// Runs `run` with the text in English: diagnostics about stored data (why a saved board could not
// be read) are for whoever debugs it, so they read the same in every language.
export function inEnglish<T>(run: () => T): T {
  const before = current
  current = 'en'
  try {
    return run()
  } finally {
    current = before
  }
}

// For `Intl` and `toLocaleString`.
export function dateLocale(): string {
  return current
}

// The text for `key` in the current language, with each `{name}` filled from `vars`.
export function t(key: MessageKey, vars?: Vars): string {
  const text = MESSAGES[current][key]
  return vars
    ? text.replace(/\{(\w+)\}/g, (match, name: string) =>
        name in vars ? String(vars[name]) : match
      )
    : text
}

// `one` when `n` is 1, else `other`; both get `{n}`.
export function tn(n: number, one: MessageKey, other: MessageKey, vars?: Vars): string {
  return t(n === 1 ? one : other, { n, ...vars })
}
