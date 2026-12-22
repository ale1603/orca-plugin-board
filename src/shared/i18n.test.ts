import { afterEach, describe, expect, it } from 'vitest'
import { inEnglish, lang, MESSAGES, resolveLang, setLang, t, tn } from './i18n'

afterEach(() => setLang('en'))

const english = new Map<string, string>(Object.entries(MESSAGES.en))
const spanish = new Map<string, string>(Object.entries(MESSAGES.es))
const keys = [...english.keys()]
const text = (messages: Map<string, string>, key: string): string => messages.get(key) ?? ''

// Words that are the same in both languages on purpose (names, loanwords, one-word labels).
const SAME = new Set<string>(['ruleForm.prompt', 'ruleForm.workspace'])

const placeholders = (value: string): string[] =>
  [...value.matchAll(/\{(\w+)\}/g)].map((match) => match[1] ?? '').toSorted()

describe('resolveLang', () => {
  it('takes every Spanish locale for Spanish and the rest for English', () => {
    for (const locale of ['es', 'es-ES', 'es_AR.UTF-8', 'es-419', ' ES-mx ']) {
      expect(resolveLang(locale)).toBe('es')
    }
    for (const locale of ['en', 'en-US', 'pt-BR', 'zh-CN', 'esperanto', '', undefined, 42]) {
      expect(resolveLang(locale)).toBe('en')
    }
  })
})

describe('the dictionaries', () => {
  it('give Spanish every key English has, and no other', () => {
    expect([...spanish.keys()].toSorted()).toEqual(keys.toSorted())
  })

  it('fill the same {placeholders} in both languages', () => {
    for (const key of keys) {
      expect(placeholders(text(spanish, key)), key).toEqual(placeholders(text(english, key)))
    }
  })

  it('translate: no Spanish text equals its English one, bar the allowed few', () => {
    const untranslated = keys.filter(
      (key) => text(spanish, key) === text(english, key) && !SAME.has(key)
    )
    expect(untranslated).toEqual([])
  })

  it('have no empty text', () => {
    for (const key of keys) {
      expect(text(english, key).trim(), key).not.toBe('')
      expect(text(spanish, key).trim(), key).not.toBe('')
    }
  })
})

describe('t and tn', () => {
  it('answer in English until a language is set', () => {
    expect(lang()).toBe('en')
    expect(t('board.label')).toBe('Board')
  })

  it('answer in the language set, and fill {placeholders}', () => {
    setLang('es')
    expect(t('board.label')).toBe('Tablero')
    expect(t('menu.cardActions', { title: 'Subir la versión' })).toBe(
      'Acciones de Subir la versión'
    )
  })

  it('leave a {placeholder} with no value as it is', () => {
    expect(t('ruleForm.templateHint')).toBe('{title} becomes the card’s title.')
  })

  it('pick the one or the other text by the count', () => {
    expect(tn(1, 'column.cardsOne', 'column.cardsMany')).toBe('1 card')
    expect(tn(3, 'column.cardsOne', 'column.cardsMany')).toBe('3 cards')
    setLang('es')
    expect(tn(1, 'column.cardsOne', 'column.cardsMany')).toBe('1 tarjeta')
    expect(tn(0, 'column.cardsOne', 'column.cardsMany')).toBe('0 tarjetas')
  })
})

describe('inEnglish', () => {
  it('runs in English and goes back to the language that was set', () => {
    setLang('es')
    expect(inEnglish(() => t('board.label'))).toBe('Board')
    expect(t('board.label')).toBe('Tablero')
  })

  it('goes back also when the run throws', () => {
    setLang('es')
    expect(() =>
      inEnglish(() => {
        throw new Error('boom')
      })
    ).toThrow('boom')
    expect(lang()).toBe('es')
  })
})
