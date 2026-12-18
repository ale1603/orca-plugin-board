import { LIMITS } from '../shared/limits'

// Where a card's description stands against the worker. `saved` lasts until the next edit or open.
export type SaveStatus = 'idle' | 'dirty' | 'saving' | 'saved' | 'failed'

// The pause after the last keystroke before the text is sent. Short: Orca may close the page
// without notice, and what is typed must have reached the worker by then.
export const SAVE_DELAY_MS = 300

export type DescriptionSaver = {
  // The text the worker does not have: typed and waiting, being sent, or refused. Null when it has
  // all of it.
  unsaved(): string | null
  // Takes the newest text and starts the pause again.
  edit(text: string): void
  // Sends what is unsaved now. Resolves true once nothing is left unsaved, false when a send failed.
  // Text whose send failed is not sent again by a flush: only by the next edit or `retry`.
  flush(): Promise<boolean>
  // Sends the unsaved text again after a failure: the person asked.
  retry(): Promise<boolean>
  // Resolves once no send is under way. Never rejects.
  idle(): Promise<void>
  status(): SaveStatus
  subscribe(listener: () => void): () => void
  // Makes this the card's editor: the one that mounted for it. Called from an effect, so StrictMode
  // may call it twice.
  claim(): void
  // False once a later editor of the same card claimed it: this one must not put text into the card.
  isCurrent(): boolean
}

type Entry = {
  text: string | null
  timer: ReturnType<typeof setTimeout> | undefined
  sending: Promise<boolean> | undefined
  // The send of `text` failed; it is not sent again on its own.
  failed: boolean
  status: SaveStatus
  listeners: Set<() => void>
  owner: DescriptionSaver | undefined
}

// One saver per card for the life of the page: text typed in a drawer that is already closed must
// still reach the worker (or stay at hand to try again), and the next open of the card must see
// what that send left. Sends of one card never overlap and always end with the newest text; a
// refused send keeps its text and is not tried again until the next edit or retry.
export function createDescriptionSavers(options: {
  // Rejects with what to tell the person.
  write(cardId: string, text: string): Promise<void>
  onError(cardId: string, error: unknown): void
  delayMs?: number
}) {
  const delay = options.delayMs ?? SAVE_DELAY_MS
  const entries = new Map<string, Entry>()

  function entryOf(cardId: string): Entry {
    const known = entries.get(cardId)
    if (known) {
      return known
    }
    const entry: Entry = {
      text: null,
      timer: undefined,
      sending: undefined,
      failed: false,
      status: 'idle',
      listeners: new Set(),
      owner: undefined
    }
    entries.set(cardId, entry)
    return entry
  }

  function setStatus(entry: Entry, status: SaveStatus): void {
    if (entry.status !== status) {
      entry.status = status
      entry.listeners.forEach((listener) => listener())
    }
  }

  // Started at once (a flush on the way out has no time to spare); a write that throws before it
  // returns counts as a refusal.
  function start(cardId: string, text: string): Promise<boolean> {
    let sent: Promise<void>
    try {
      sent = options.write(cardId, text)
    } catch (error) {
      sent = Promise.reject(error)
    }
    return sent.then(
      () => true,
      (error: unknown) => {
        try {
          options.onError(cardId, error)
        } catch {
          // A report that fails must not stop the loop: `sending` has to be cleared.
        }
        return false
      }
    )
  }

  // The only sender of a card. Its last step runs after an await, so `sending` is set before it is
  // cleared.
  function drain(cardId: string, entry: Entry): Promise<boolean> {
    if (entry.sending) {
      return entry.sending
    }
    if (entry.text === null) {
      return Promise.resolve(true)
    }
    const loop = async (): Promise<boolean> => {
      while (entry.text !== null) {
        const text = entry.text
        setStatus(entry, 'saving')
        const sent = await start(cardId, text)
        // Typed meanwhile: still unsaved, the next turn sends it (it was never sent, so even after
        // a failure it is not a failed text).
        if (entry.text !== text) {
          continue
        }
        if (!sent) {
          entry.sending = undefined
          entry.failed = true
          setStatus(entry, 'failed')
          return false
        }
        entry.text = null
        entry.failed = false
      }
      entry.sending = undefined
      setStatus(entry, 'saved')
      return true
    }
    entry.sending = loop()
    return entry.sending
  }

  function flush(cardId: string, entry: Entry): Promise<boolean> {
    clearTimeout(entry.timer)
    entry.timer = undefined
    return entry.failed ? Promise.resolve(false) : drain(cardId, entry)
  }

  // Called once when a card's editor mounts, never on a re-render.
  function open(cardId: string): DescriptionSaver {
    const entry = entryOf(cardId)
    // Quietly: the last editor is going and the new one has not subscribed yet.
    if (entry.text === null && !entry.sending) {
      entry.status = 'idle'
    }
    const saver: DescriptionSaver = {
      unsaved: () => entry.text,
      edit(text) {
        entry.text = text
        entry.failed = false
        clearTimeout(entry.timer)
        // Text over the limit waits until it is shortened: the editor's counter says why, and a
        // send could only fail again on every pause.
        entry.timer =
          text.length > LIMITS.description
            ? undefined
            : setTimeout(() => void drain(cardId, entry), delay)
        // A send under way keeps saying so until it ends; the loop then sends this text.
        setStatus(entry, entry.sending ? 'saving' : 'dirty')
      },
      flush: () => flush(cardId, entry),
      retry() {
        entry.failed = false
        return flush(cardId, entry)
      },
      async idle() {
        await entry.sending
      },
      status: () => entry.status,
      subscribe(listener) {
        entry.listeners.add(listener)
        return () => void entry.listeners.delete(listener)
      },
      claim() {
        entry.owner = saver
      },
      isCurrent: () => entry.owner === saver
    }
    return saver
  }

  return {
    open,
    // The page is going away: every card's unsaved text is sent now, a failed one too (its last
    // chance), and past a send still under way, whose answer may never come. The worker keeps
    // the save with the highest number, so the newest text wins whichever arrives first.
    leave: (): Promise<boolean[]> =>
      Promise.all(
        [...entries].map(([cardId, entry]) => {
          clearTimeout(entry.timer)
          entry.timer = undefined
          return entry.sending && entry.text !== null
            ? start(cardId, entry.text)
            : drain(cardId, entry)
        })
      ),
    // Forgets the unsaved text of a card being deleted, so it is not sent to a card that is gone.
    discard(cardId: string): void {
      const entry = entries.get(cardId)
      if (entry) {
        clearTimeout(entry.timer)
        entry.timer = undefined
        entry.text = null
        entry.failed = false
        // No editor is the deleted card's any more.
        entry.owner = undefined
        setStatus(entry, 'idle')
      }
    }
  }
}

export type DescriptionSavers = ReturnType<typeof createDescriptionSavers>
