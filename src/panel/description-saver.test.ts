import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createDescriptionSavers, SAVE_DELAY_MS } from './description-saver'

type Send = { cardId: string; text: string; resolve(): void; reject(error: Error): void }

// Every send waits until the test settles it, so what overlaps and what is under way is explicit.
function setUp(report?: () => void) {
  const sends: Send[] = []
  const errors: unknown[] = []
  const savers = createDescriptionSavers({
    write: (cardId, text) =>
      new Promise<void>((resolve, reject) => void sends.push({ cardId, text, resolve, reject })),
    onError: report ?? ((_cardId, error) => void errors.push(error))
  })
  return { sends, errors, ...savers }
}

const texts = (sends: readonly Send[]): string[] => sends.map((send) => send.text)

describe('description savers', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('sends once, the newest text, after the pause that follows the last keystroke', async () => {
    const { sends, open } = setUp()
    const saver = open('card-a')
    saver.edit('S')
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS - 1)
    saver.edit('Ship')
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS - 1)
    saver.edit('Ship it')
    expect(sends).toHaveLength(0)
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    expect(texts(sends)).toEqual(['Ship it'])
  })

  it('sends at once on flush, and the pause that was running sends nothing more', async () => {
    const { sends, open } = setUp()
    const saver = open('card-a')
    saver.edit('typed right before closing')
    const flushed = saver.flush()
    expect(texts(sends)).toEqual(['typed right before closing'])
    sends[0]?.resolve()
    expect(await flushed).toBe(true)
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS * 3)
    expect(sends).toHaveLength(1)
    expect(saver.unsaved()).toBeNull()
  })

  it('never has two sends of a card under way, and the last one carries the newest text', async () => {
    const { sends, open } = setUp()
    const saver = open('card-a')
    saver.edit('one')
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    saver.edit('two')
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    // The pause for "two" ended while "one" is still on its way: it waits its turn.
    expect(texts(sends)).toEqual(['one'])
    expect(saver.status()).toBe('saving')
    saver.edit('three')
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    sends[0]?.resolve()
    await vi.advanceTimersByTimeAsync(0)
    // What was typed meanwhile goes as one send of the newest text, never dropped.
    expect(texts(sends)).toEqual(['one', 'three'])
    expect(saver.unsaved()).toBe('three')
    sends[1]?.resolve()
    await vi.advanceTimersByTimeAsync(0)
    expect(saver.unsaved()).toBeNull()
    expect(saver.status()).toBe('saved')
  })

  it('keeps refused text, does not send it again by itself or on a flush, and sends it on retry or the next edit', async () => {
    const { sends, errors, open } = setUp()
    const saver = open('card-a')
    saver.edit('the only copy')
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    sends[0]?.reject(new Error('No room left.'))
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS * 5)
    expect(errors).toEqual([new Error('No room left.')])
    expect(sends).toHaveLength(1)
    expect(saver.status()).toBe('failed')
    expect(saver.unsaved()).toBe('the only copy')

    // Closing the drawer, switching card or leaving the field flush: none sends it again.
    expect(await saver.flush()).toBe(false)
    expect(sends).toHaveLength(1)
    expect(saver.unsaved()).toBe('the only copy')

    const again = saver.retry()
    expect(texts(sends)).toEqual(['the only copy', 'the only copy'])
    sends[1]?.resolve()
    expect(await again).toBe(true)
    expect(saver.unsaved()).toBeNull()
    expect(saver.status()).toBe('saved')
    // Saved: a flush has nothing to send and says all is saved.
    expect(await saver.flush()).toBe(true)

    saver.edit('more')
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    sends[2]?.reject(new Error('Refused.'))
    await vi.advanceTimersByTimeAsync(0)
    // An edit makes it new text: the next flush (leaving the field) sends it.
    saver.edit('more text')
    void saver.flush()
    expect(texts(sends).slice(2)).toEqual(['more', 'more text'])
  })

  it('answers a failed flush with false, keeps the text, and the pause it cut short sends nothing', async () => {
    const { sends, open } = setUp()
    const saver = open('card-a')
    saver.edit('x')
    const flushed = saver.flush()
    sends[0]?.reject(new Error('Timed out.'))
    expect(await flushed).toBe(false)
    expect(saver.unsaved()).toBe('x')
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS * 3)
    expect(sends).toHaveLength(1)
  })

  it('counts a write that throws before it returns as a refusal, and is not stuck after it', async () => {
    const errors: unknown[] = []
    const { open } = createDescriptionSavers({
      write: () => {
        throw new Error('No bridge.')
      },
      onError: (_cardId, error) => void errors.push(error)
    })
    const saver = open('card-a')
    saver.edit('x')
    expect(await saver.flush()).toBe(false)
    expect(saver.unsaved()).toBe('x')
    expect(await saver.retry()).toBe(false)
    expect(errors).toHaveLength(2)
  })

  it('is not stuck after an error report that throws', async () => {
    const { sends, open } = setUp(() => {
      throw new Error('The toast failed.')
    })
    const saver = open('card-a')
    // Through the timer, whose `void drain()` has no one to catch a rejection.
    saver.edit('kept')
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    sends[0]?.reject(new Error('Refused.'))
    await vi.advanceTimersByTimeAsync(0)
    expect(saver.status()).toBe('failed')
    const again = saver.retry()
    expect(texts(sends)).toEqual(['kept', 'kept'])
    sends[1]?.resolve()
    expect(await again).toBe(true)
  })

  it('sends nothing when nothing was typed, so opening a card never writes its text', async () => {
    const { sends, open, leave } = setUp()
    const saver = open('card-a')
    expect(await saver.flush()).toBe(true)
    expect(await leave()).toEqual([true])
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS * 3)
    expect(sends).toHaveLength(0)
    expect(saver.status()).toBe('idle')
  })

  it('keeps unsaved text after its editor closes, for the next editor of the card', async () => {
    const { sends, open } = setUp()
    open('card-a').edit('left behind')
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    sends[0]?.reject(new Error('Refused.'))
    await vi.advanceTimersByTimeAsync(0)
    const reopened = open('card-a')
    expect(reopened.unsaved()).toBe('left behind')
    expect(reopened.status()).toBe('failed')
    // Reopening does not send it again by itself.
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS * 3)
    expect(sends).toHaveLength(1)
  })

  it('a new editor of a saved card starts quiet', async () => {
    const { sends, open } = setUp()
    const first = open('card-a')
    first.edit('done')
    void first.flush()
    sends[0]?.resolve()
    await vi.advanceTimersByTimeAsync(0)
    expect(first.status()).toBe('saved')
    expect(open('card-a').status()).toBe('idle')
  })

  it('lets a read wait for the send under way, and for nothing else', async () => {
    const { sends, open } = setUp()
    const saver = open('card-a')
    let idle = false
    void saver.idle().then(() => (idle = true))
    await vi.advanceTimersByTimeAsync(0)
    expect(idle).toBe(true)

    saver.edit('closing text')
    void saver.flush()
    idle = false
    void saver.idle().then(() => (idle = true))
    await vi.advanceTimersByTimeAsync(0)
    expect(idle).toBe(false)
    sends[0]?.resolve()
    await vi.advanceTimersByTimeAsync(0)
    expect(idle).toBe(true)
  })

  it('keeps each card apart: one card sending neither holds up nor mixes with another', () => {
    const { sends, open } = setUp()
    const a = open('card-a')
    const b = open('card-b')
    a.edit('text of a')
    b.edit('text of b')
    void a.flush()
    void b.flush()
    expect(sends.map((send) => [send.cardId, send.text])).toEqual([
      ['card-a', 'text of a'],
      ['card-b', 'text of b']
    ])
  })

  it('sends every card with unsaved text at once when the page goes', async () => {
    const { sends, open, leave } = setUp()
    open('card-a').edit('a')
    open('card-b')
    open('card-c').edit('c')
    const all = leave()
    expect(sends.map((send) => [send.cardId, send.text])).toEqual([
      ['card-a', 'a'],
      ['card-c', 'c']
    ])
    sends[0]?.resolve()
    sends[1]?.reject(new Error('Refused.'))
    expect(await all).toEqual([true, true, false])
  })

  it('on leaving, sends the newest text past a send whose answer may never come', async () => {
    const { sends, open, leave } = setUp()
    const saver = open('card-a')
    saver.edit('first')
    void saver.flush()
    saver.edit('first and more')
    void leave()
    // Not after the first answer: the page is gone by then.
    expect(texts(sends)).toEqual(['first', 'first and more'])
  })

  it('on leaving, gives a failed text its last send', async () => {
    const { sends, open, leave } = setUp()
    const saver = open('card-a')
    saver.edit('refused once')
    void saver.flush()
    sends[0]?.reject(new Error('Timed out.'))
    await vi.advanceTimersByTimeAsync(0)
    expect(saver.status()).toBe('failed')
    void leave()
    expect(texts(sends)).toEqual(['refused once', 'refused once'])
  })

  it('sends text typed while a send fails, as it was never sent', async () => {
    const { sends, errors, open } = setUp()
    const saver = open('card-a')
    saver.edit('one')
    void saver.flush()
    saver.edit('one two')
    sends[0]?.reject(new Error('Timed out.'))
    await vi.advanceTimersByTimeAsync(0)
    expect(errors).toHaveLength(1)
    expect(texts(sends)).toEqual(['one', 'one two'])
    sends[1]?.resolve()
    await vi.advanceTimersByTimeAsync(0)
    expect(saver.status()).toBe('saved')
    expect(saver.unsaved()).toBeNull()
  })

  it('forgets the unsaved text of a deleted card, and its editor is no longer current', async () => {
    const { sends, open, discard, leave } = setUp()
    const editor = open('card-a')
    editor.claim()
    editor.edit('doomed')
    discard('card-a')
    expect(editor.isCurrent()).toBe(false)
    expect(editor.status()).toBe('idle')
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS * 3)
    await leave()
    expect(sends).toHaveLength(0)
    expect(open('card-a').unsaved()).toBeNull()
  })

  it('knows which editor of a card is the latest, so a late result cannot reach a newer one', () => {
    const { open } = setUp()
    const first = open('card-a')
    first.claim()
    expect(first.isCurrent()).toBe(true)

    // Opening claims nothing: a render may open twice (StrictMode) and only one editor mounts.
    const second = open('card-a')
    expect(first.isCurrent()).toBe(true)
    expect(second.isCurrent()).toBe(false)

    second.claim()
    second.claim()
    expect(second.isCurrent()).toBe(true)
    expect(first.isCurrent()).toBe(false)

    open('card-b').claim()
    expect(second.isCurrent()).toBe(true)
  })

  it('tells its listeners each change of status until they unsubscribe', async () => {
    const { sends, open } = setUp()
    const saver = open('card-a')
    const seen: string[] = []
    const off = saver.subscribe(() => void seen.push(saver.status()))
    saver.edit('x')
    await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS)
    sends[0]?.resolve()
    await vi.advanceTimersByTimeAsync(0)
    expect(seen).toEqual(['dirty', 'saving', 'saved'])
    off()
    saver.edit('y')
    expect(seen).toHaveLength(3)
  })
})
