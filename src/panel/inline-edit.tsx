import { useEffect, useId, useRef, useState, type ChangeEvent, type KeyboardEvent } from 'react'
import type { MessageKey } from '../shared/i18n'
import { editOutcome, measure, type EditEnd } from './text-entry'

// The characters typed against the limit, shown only near it.
export function CharCount({ id, text, max }: { id: string; text: string; max: number }) {
  const { length, near, over } = measure(text, max)
  return near ? (
    <span id={id} className={over ? 'char-count is-over' : 'char-count'}>
      {length}/{max}
    </span>
  ) : null
}

type Props = {
  initial: string
  label: string
  placeholder?: string
  limit: { tooLong: MessageKey; max: number }
  // A card title wraps as it does on the card; a name is one line.
  multiline?: boolean
  className: string
  // Resolves true once the worker took the text.
  onSubmit(text: string): Promise<boolean>
  // The field goes. `refocus`: it still had the focus, so the focus goes back where the edit began.
  onClose(refocus: boolean): void
  tell(text: string): void
}

// Text edited in place: a rename, or a new column's name. Enter sends and waits for the worker,
// so a refused text stays to be fixed; leaving the field sends too; Escape puts the old text back.
export function InlineEdit(props: Props) {
  const { initial, limit, onSubmit, onClose, tell } = props
  const [draft, setDraft] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [invalid, setInvalid] = useState(false)
  const field = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null)
  // Once closed, a blur that removing the field may cause must do nothing.
  const done = useRef(false)
  const countId = useId()

  useEffect(() => {
    field.current?.focus()
    field.current?.select()
  }, [])

  function close(refocus: boolean): void {
    done.current = true
    onClose(refocus)
  }

  function end(how: EditEnd): void {
    if (done.current || busy) {
      return
    }
    const outcome = editOutcome(draft, initial, how, limit)
    if (outcome.kind === 'close') {
      close(how !== 'blur')
    } else if (outcome.kind === 'stay') {
      setInvalid(true)
      if (outcome.problem) {
        tell(outcome.problem)
      }
    } else if (how === 'blur') {
      void onSubmit(outcome.text)
      close(false)
    } else {
      setBusy(true)
      void onSubmit(outcome.text).then((taken) => {
        if (taken) {
          close(document.activeElement === field.current)
        } else {
          setBusy(false)
        }
      })
    }
  }

  const common = {
    className: props.className,
    value: draft,
    readOnly: busy,
    placeholder: props.placeholder,
    'aria-label': props.label,
    'aria-invalid': invalid || undefined,
    'aria-busy': busy || undefined,
    'aria-describedby': measure(draft, limit.max).near ? countId : undefined,
    onChange(event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) {
      setDraft(event.target.value)
      setInvalid(false)
    },
    onKeyDown(event: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) {
      if (event.nativeEvent.isComposing) {
        return
      }
      if (event.key === 'Enter' || event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        end(event.key === 'Enter' ? 'enter' : 'escape')
      }
    },
    // Not when the whole frame loses the focus (another window): the field is still there after.
    onBlur: () => document.hasFocus() && end('blur')
  }
  return (
    <>
      {props.multiline ? (
        <textarea ref={(element) => void (field.current = element)} rows={1} {...common} />
      ) : (
        <input ref={(element) => void (field.current = element)} {...common} />
      )}
      <CharCount id={countId} text={draft} max={limit.max} />
    </>
  )
}
