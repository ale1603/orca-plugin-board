import { describe, expect, it } from 'vitest'
import { cardKey, focusesSearch, opensQuickAdd, type KeyPress } from './shortcuts'

const press = (key: string, extra: Partial<KeyPress> = {}): KeyPress => ({
  key,
  altKey: false,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  repeat: false,
  defaultPrevented: false,
  ...extra
})
const free = { typing: false, overlay: false, dragging: false }
const MODIFIERS = ['altKey', 'ctrlKey', 'metaKey', 'shiftKey'] as const

describe('opensQuickAdd', () => {
  it('opens on a bare N, whatever caps lock says', () => {
    expect(opensQuickAdd(press('n'), free)).toBe(true)
    expect(opensQuickAdd(press('N'), free)).toBe(true)
  })

  it('leaves other keys and every chord alone', () => {
    expect(opensQuickAdd(press('m'), free)).toBe(false)
    for (const modifier of MODIFIERS) {
      expect(opensQuickAdd(press('n', { [modifier]: true }), free)).toBe(false)
    }
  })

  it('ignores a held key and a key something else already used', () => {
    expect(opensQuickAdd(press('n', { repeat: true }), free)).toBe(false)
    expect(opensQuickAdd(press('n', { defaultPrevented: true }), free)).toBe(false)
  })

  it('never fires while typing, with a dialog or menu open, or during a drag', () => {
    expect(opensQuickAdd(press('n'), { ...free, typing: true })).toBe(false)
    expect(opensQuickAdd(press('n'), { ...free, overlay: true })).toBe(false)
    expect(opensQuickAdd(press('n'), { ...free, dragging: true })).toBe(false)
  })
})

describe('focusesSearch', () => {
  it('takes Ctrl+F and Cmd+F', () => {
    expect(focusesSearch(press('f', { ctrlKey: true }))).toBe(true)
    expect(focusesSearch(press('F', { metaKey: true }))).toBe(true)
  })

  it('leaves F alone, and Ctrl+Shift+F, Ctrl+Alt+F and a used key', () => {
    expect(focusesSearch(press('f'))).toBe(false)
    expect(focusesSearch(press('f', { ctrlKey: true, shiftKey: true }))).toBe(false)
    expect(focusesSearch(press('f', { ctrlKey: true, altKey: true }))).toBe(false)
    expect(focusesSearch(press('f', { ctrlKey: true, defaultPrevented: true }))).toBe(false)
  })
})

describe('cardKey', () => {
  it('F2 renames; Delete and Backspace ask to delete', () => {
    expect(cardKey(press('F2'))).toBe('rename')
    expect(cardKey(press('Delete'))).toBe('delete')
    expect(cardKey(press('Backspace'))).toBe('delete')
  })

  it('the context menu key and Shift+F10 open the menu', () => {
    expect(cardKey(press('ContextMenu'))).toBe('menu')
    expect(cardKey(press('F10', { shiftKey: true }))).toBe('menu')
    expect(cardKey(press('F10'))).toBeUndefined()
  })

  it('ignores chords, a held Delete, keys used elsewhere and other keys', () => {
    for (const modifier of MODIFIERS) {
      expect(cardKey(press('Delete', { [modifier]: true }))).toBeUndefined()
      expect(cardKey(press('F2', { [modifier]: true }))).toBeUndefined()
    }
    expect(cardKey(press('Delete', { repeat: true }))).toBeUndefined()
    expect(cardKey(press('F2', { defaultPrevented: true }))).toBeUndefined()
    expect(cardKey(press('Enter'))).toBeUndefined()
    expect(cardKey(press(' '))).toBeUndefined()
  })
})
