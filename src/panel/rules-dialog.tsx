import { useId, useState } from 'react'
import { LIMITS } from '../shared/limits'
import type { Rule } from '../shared/types'
import { focusSoon, useNewMessage, type BoardActions } from './actions'
import {
  draftOf,
  draftProblems,
  EMPTY_DRAFT,
  firstProblem,
  ruleCommand,
  sameEdit,
  type DraftField,
  type RuleDraft
} from './rule-draft'
import { RuleFields } from './rule-fields'
import { ADD_RULE, editButtonOf, RuleList } from './rule-list'
import { Dialog } from './ui/dialog'
import { usePickTargets } from './use-pick-targets'

// The form's key for a rule not yet added.
const NEW = ''

const FULL = `A column holds at most ${LIMITS.rulesPerColumn} rules.`

const STALE =
  'This rule was changed elsewhere, so your unsaved edit was dropped. The form shows the rule as it is now.'

// What was typed in a form, and the rule as it was when the typing began (none for a new rule).
type Kept = { draft: RuleDraft; base: Rule | undefined }

// A column's rules: the list, and the form that adds or edits one in the same dialog. Escape or a
// press outside leaves the form but keeps what was typed until it is saved or cancelled, so a
// stray press never loses a long prompt. A kept edit of a rule changed elsewhere since is dropped
// rather than saved over the newer rule.
export function RulesDialog({
  columnId,
  actions,
  onClose
}: {
  columnId: string
  actions: BoardActions
  onClose(): void
}) {
  const targets = usePickTargets()
  const message = useNewMessage(actions)
  // The form shown: NEW, a rule's id, or none (the list).
  const [editing, setEditing] = useState<string>()
  const [drafts, setDrafts] = useState<Readonly<Record<string, Kept>>>({})
  const [tried, setTried] = useState(false)
  const [busy, setBusy] = useState(false)
  const formId = useId()
  const column = actions.board.columns.find((entry) => entry.id === columnId)
  if (!column) {
    return null
  }
  const rule = column.rules.find((entry) => entry.id === editing)
  const full = column.rules.length >= LIMITS.rulesPerColumn
  const status = (
    <p className="dialog-status" role="status">
      {message.text}
    </p>
  )

  const forget = (key: string): void =>
    setDrafts((all) => Object.fromEntries(Object.entries(all).filter(([at]) => at !== key)))

  // True, after dropping the draft and saying why, when the rule changed since the typing began.
  function dropStale(key: string): boolean {
    const base = drafts[key]?.base
    const now = column?.rules.find((entry) => entry.id === key)
    if (base === undefined || now === undefined || sameEdit(base, now)) {
      return false
    }
    forget(key)
    actions.tell(STALE)
    return true
  }

  function open(key: string): void {
    dropStale(key)
    setEditing(key)
    setTried(false)
  }

  if (editing === undefined) {
    return (
      <Dialog
        title={`Rules of ${column.name}`}
        description={`Each rule that is on starts its agent on every card moved into ${column.name}, one card at a time. A rule turned off starts nothing, and its queued runs are skipped.`}
        onClose={onClose}
        actions={
          <>
            <button type="button" className="button" onClick={onClose}>
              Close
            </button>
            {/* Keyed apart from the form's submit button: React must not turn this very button
                into a submit while its click is still being handled. */}
            <button
              key="add"
              type="button"
              className="button is-primary"
              data-rules-add=""
              data-autofocus=""
              aria-disabled={full ? 'true' : undefined}
              title={full ? FULL : undefined}
              onClick={() => (full ? actions.tell(FULL) : open(NEW))}
            >
              Add rule
            </button>
          </>
        }
      >
        <RuleList
          column={column}
          actions={actions}
          lists={targets.status === 'ready' ? targets.lists : undefined}
          onEdit={open}
        />
        {status}
      </Dialog>
    )
  }

  const key = editing
  const draft = drafts[key]?.draft ?? (rule ? draftOf(rule) : EMPTY_DRAFT)
  const problems = tried ? draftProblems(draft) : {}
  const idOf = (field: DraftField): string => `${formId}-${field}`

  // Back to the list, with the focus on what opened the form.
  function leave(keep: boolean): void {
    if (!keep) {
      forget(key)
    }
    setEditing(undefined)
    message.clear()
    focusSoon(() => document.querySelector(key === NEW ? ADD_RULE : editButtonOf(key)))
  }

  function save(): void {
    message.clear()
    if (dropStale(key)) {
      setTried(false)
      return
    }
    setTried(true)
    const first = firstProblem(draftProblems(draft))
    if (first) {
      document.getElementById(idOf(first))?.focus()
      return
    }
    setBusy(true)
    void actions.act(ruleCommand(draft, columnId, key === NEW ? undefined : key)).then((saved) => {
      setBusy(false)
      if (saved) {
        leave(false)
      }
    })
  }

  return (
    <Dialog
      title={rule ? `Edit ${rule.name}` : `New rule in ${column.name}`}
      onClose={() => leave(true)}
      actions={
        <>
          <button type="button" className="button" onClick={() => leave(false)}>
            Cancel
          </button>
          <button
            key="save"
            type="submit"
            form={formId}
            className="button is-primary"
            aria-disabled={busy ? 'true' : undefined}
          >
            {rule ? 'Save' : 'Add rule'}
          </button>
        </>
      }
    >
      <form
        id={formId}
        noValidate
        aria-busy={busy || undefined}
        onSubmit={(event) => {
          event.preventDefault()
          if (!busy) {
            save()
          }
        }}
      >
        <RuleFields
          draft={draft}
          problems={problems}
          targets={targets}
          isNew={!rule}
          columnName={column.name}
          idOf={idOf}
          onChange={(patch) =>
            setDrafts((all) => ({
              ...all,
              [key]: { draft: { ...draft, ...patch }, base: all[key]?.base ?? rule }
            }))
          }
        />
      </form>
      {status}
    </Dialog>
  )
}
