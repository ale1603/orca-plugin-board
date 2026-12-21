import { describe, expect, it } from 'vitest'
import { cardLink, httpUrl, LINK_REF_MAX, LINK_URL_MAX } from './card-link'
import { Refusal } from './context'

describe('a card’s link', () => {
  it('is an http or https address with a short name', () => {
    expect(cardLink({ url: 'https://gitlab.example.com/a/b/-/issues/1', ref: 'a/b#1' })).toEqual({
      url: 'https://gitlab.example.com/a/b/-/issues/1',
      ref: 'a/b#1'
    })
    expect(httpUrl('http://localhost:3000/x', 'The link')).toBe('http://localhost:3000/x')
  })

  it.each([
    ['not an address', 'issue 1'],
    ['a script address', 'javascript:alert(1)'],
    ['a file address', 'file:///etc/passwd'],
    ['an address with a space', 'https://a.example/x y'],
    ['an address with a control character', 'https://a.example/\u001b[0m'],
    ['a long address', `https://a.example/${'x'.repeat(LINK_URL_MAX)}`],
    ['no text', '']
  ])('refuses %s', (_name, url) => {
    expect(() => cardLink({ url, ref: 'a#1' })).toThrow(Refusal)
  })

  it('refuses an empty or long name, a missing part, and fields it does not know', () => {
    const url = 'https://a.example/x'
    expect(() => cardLink({ url, ref: ' ' })).toThrow(Refusal)
    expect(() => cardLink({ url, ref: 'r'.repeat(LINK_REF_MAX + 1) })).toThrow(Refusal)
    expect(() => cardLink({ url })).toThrow(Refusal)
    expect(() => cardLink({ url, ref: 'a#1', extra: 1 })).toThrow(Refusal)
    expect(() => cardLink('https://a.example/x')).toThrow(Refusal)
  })
})
