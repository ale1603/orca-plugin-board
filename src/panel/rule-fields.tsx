import type { ReactNode } from 'react'
import { LIMITS } from '../shared/limits'
import type { PickSource, PickTargets } from '../shared/protocol'
import { CharCount } from './inline-edit'
import { botOf, botPatch, projectKey, type DraftField, type RuleDraft } from './rule-draft'
import type { Targets } from './use-pick-targets'

type Props = {
  draft: RuleDraft
  // What the worker would refuse, shown once the person has tried to save.
  problems: Partial<Record<DraftField, string>>
  targets: Targets
  // A new rule also says whether it starts on; an existing one is switched in the list.
  isNew: boolean
  columnName: string
  // Each field's element id, so the first one with a problem can take the focus.
  idOf(field: DraftField): string
  onChange(patch: Partial<RuleDraft>): void
}

type Option = { value: string; label: string }

const hintId = (id: string): string => `${id}-hint`

// A field's label, its control, and below it either what is wrong or a hint.
function Field(props: {
  id: string
  label: string
  problem: string | undefined
  hint?: ReactNode
  extra?: ReactNode
  children: ReactNode
}) {
  return (
    <div className="form-field">
      <div className="form-label-row">
        <label className="form-label" htmlFor={props.id}>
          {props.label}
        </label>
        {props.extra}
      </div>
      {props.children}
      {props.problem || props.hint ? (
        <p id={hintId(props.id)} className={props.problem ? 'form-problem' : 'form-hint'}>
          {props.problem ?? props.hint}
        </p>
      ) : null}
    </div>
  )
}

const aria = (id: string, problem: string | undefined, hint: unknown) => ({
  id,
  'aria-invalid': problem ? true : undefined,
  'aria-describedby': problem || hint ? hintId(id) : undefined
})

// A list to pick from when Orca listed some, else a text field for the id. An id the rule holds
// that the list lacks stays as it is, marked, so saving never points the rule somewhere else.
function IdPicker(props: {
  id: string
  value: string
  // The id as the person knows it, when `value` is a key made from it.
  shown?: string
  options: Option[] | 'loading' | undefined
  noun: string
  problem: string | undefined
  hint: unknown
  onPick(value: string): void
}) {
  const { value, options, noun } = props
  const shown = props.shown ?? value
  const common = aria(props.id, props.problem, props.hint)
  if (options === undefined) {
    return (
      <input
        {...common}
        className="field"
        value={value}
        placeholder={`The ${noun} id`}
        spellCheck={false}
        onChange={(event) => props.onPick(event.target.value)}
      />
    )
  }
  const loading = options === 'loading'
  const listed = loading ? [] : options
  return (
    <select
      {...common}
      className="field"
      value={value}
      disabled={loading}
      onChange={(event) => props.onPick(event.target.value)}
    >
      <option value="" disabled>
        {loading ? 'Loading…' : `Choose a ${noun}`}
      </option>
      {value !== '' && !listed.some((option) => option.value === value) ? (
        <option value={value}>{loading ? shown : `${shown} (not listed by Orca)`}</option>
      ) : null}
      {listed.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  )
}

// Orca's lists as options: 'loading', or undefined when there is nothing to pick from (the list
// could not be read, or is empty) so the id is typed.
function optionsOf<T>(
  targets: Targets,
  list: (lists: PickTargets) => T[],
  option: (entry: T) => Option
): Option[] | 'loading' | undefined {
  if (targets.status === 'loading') {
    return 'loading'
  }
  const entries = targets.status === 'ready' ? list(targets.lists) : []
  return entries.length > 0 ? entries.map(option) : undefined
}

// The fields of the rule form. Ids are typed when Orca's lists are not there.
export function RuleFields({ draft, problems, targets, isNew, columnName, idOf, onChange }: Props) {
  const lists = targets.status === 'ready' ? targets.lists : undefined
  // Said when one list could not be read or is empty (a whole failed request is said once, above).
  const typed = (source: PickSource, what: string, options: unknown): string | undefined => {
    if (lists?.failed.includes(source)) {
      return `Orca could not list ${what}; type the id.`
    }
    return lists && options === undefined ? `Orca lists no ${what}; type the id.` : undefined
  }
  const projects = lists?.projects ?? []
  const manyHosts = new Set(projects.map((project) => project.hostId)).size > 1
  const workspaceOptions = optionsOf(
    targets,
    (all) => all.workspaces,
    (workspace) => ({ value: workspace.id, label: workspace.name })
  )
  const projectOptions = optionsOf(
    targets,
    (all) => all.projects,
    (project) => ({
      value: projectKey(project.id, project.hostId),
      label: manyHosts ? `${project.name} (${project.hostId})` : project.name
    })
  )
  // A rule saved without a host matches its project by id alone.
  const picked =
    draft.hostId === ''
      ? projects.find((project) => project.id === draft.projectId)
      : projects.find(
          (project) => project.id === draft.projectId && project.hostId === draft.hostId
        )
  const projectValue =
    draft.projectId === '' ? '' : projectKey(draft.projectId, picked?.hostId ?? draft.hostId)
  const agentsId = `${idOf('agent')}-list`
  const botId = `${idOf('agent')}-bot`
  const bots = lists?.bots ?? []
  const bot = botOf(draft, lists)
  let agentHint = 'The agent id, as Orca names it.'
  if (lists?.failed.includes('agents')) {
    agentHint = 'Orca could not list its agents; type the agent id as Orca names it.'
  } else if ((lists?.agents.length ?? 0) > 0) {
    agentHint =
      'Suggested: the agents Orca lists in the focused workspace. Any agent id can be typed.'
  }
  const promptLength = draft.prompt.trim().length
  const fieldOf = (field: DraftField) => ({ id: idOf(field), problem: problems[field] })

  return (
    <div className="form-fields">
      {targets.status === 'failed' ? (
        <p className="form-note">
          Orca’s workspaces, projects and agents could not be listed: {targets.error} Type the ids
          instead.
        </p>
      ) : null}
      <Field
        {...fieldOf('name')}
        label="Name"
        extra={<CharCount id={`${idOf('name')}-count`} text={draft.name} max={LIMITS.ruleName} />}
      >
        <input
          {...aria(idOf('name'), problems.name, undefined)}
          className="field"
          value={draft.name}
          autoFocus
          onChange={(event) => onChange({ name: event.target.value })}
        />
      </Field>
      {bots.length > 0 ? (
        <Field
          id={botId}
          problem={undefined}
          label="Bot (optional)"
          hint="The rule runs in the bot’s own folder, so it works from its own files. Picking a bot sets the agent and the workspace below."
        >
          <select
            {...aria(botId, undefined, true)}
            className="field"
            value={bot?.workspaceId ?? ''}
            onChange={(event) => {
              const picked = bots.find((entry) => entry.workspaceId === event.target.value)
              onChange(picked ? botPatch(picked) : bot ? { workspaceId: '' } : {})
            }}
          >
            <option value="">No bot</option>
            {bots.map((entry) => (
              <option key={entry.workspaceId} value={entry.workspaceId}>
                {entry.name}
              </option>
            ))}
          </select>
        </Field>
      ) : null}
      <Field {...fieldOf('agent')} label="Agent" hint={agentHint}>
        <input
          {...aria(idOf('agent'), problems.agent, agentHint)}
          className="field"
          value={draft.agent}
          list={lists?.agents.length ? agentsId : undefined}
          spellCheck={false}
          autoComplete="off"
          onChange={(event) => onChange({ agent: event.target.value })}
        />
        {lists?.agents.length ? (
          <datalist id={agentsId}>
            {lists.agents.map((agent) => (
              <option key={agent} value={agent} />
            ))}
          </datalist>
        ) : null}
      </Field>
      <Field
        {...fieldOf('prompt')}
        label="Prompt"
        hint="What the agent should do. The card’s title and description follow it."
        extra={
          <span className={promptLength > LIMITS.prompt ? 'char-count is-over' : 'char-count'}>
            {promptLength}/{LIMITS.prompt}
          </span>
        }
      >
        <textarea
          {...aria(idOf('prompt'), problems.prompt, true)}
          className="field form-prompt"
          rows={5}
          value={draft.prompt}
          onChange={(event) => onChange({ prompt: event.target.value })}
        />
      </Field>
      <fieldset className="form-choices">
        <legend className="form-label">Runs in</legend>
        <label className="choice">
          <input
            type="radio"
            name={`${idOf('workspaceId')}-mode`}
            checked={draft.mode === 'existing'}
            onChange={() => onChange({ mode: 'existing' })}
          />
          <span>An existing workspace, in a new terminal</span>
        </label>
        <label className="choice">
          <input
            type="radio"
            name={`${idOf('workspaceId')}-mode`}
            checked={draft.mode === 'new'}
            onChange={() => onChange({ mode: 'new' })}
          />
          <span>A new workspace for each card</span>
        </label>
      </fieldset>
      {draft.mode === 'existing' ? (
        <Field
          {...fieldOf('workspaceId')}
          label="Workspace"
          hint={typed('workspaces', 'workspaces', workspaceOptions)}
        >
          <IdPicker
            {...fieldOf('workspaceId')}
            hint={typed('workspaces', 'workspaces', workspaceOptions)}
            value={draft.workspaceId}
            options={workspaceOptions}
            noun="workspace"
            onPick={(workspaceId) => onChange({ workspaceId })}
          />
        </Field>
      ) : (
        <>
          <Field
            {...fieldOf('projectId')}
            label="Project"
            hint={typed('projects', 'git projects', projectOptions)}
          >
            <IdPicker
              {...fieldOf('projectId')}
              hint={typed('projects', 'git projects', projectOptions)}
              value={projectOptions === undefined ? draft.projectId : projectValue}
              shown={draft.projectId}
              options={projectOptions}
              noun="project"
              onPick={(value) => {
                const project = projects.find(
                  (entry) => projectKey(entry.id, entry.hostId) === value
                )
                onChange(
                  project ? { projectId: project.id, hostId: project.hostId } : { projectId: value }
                )
              }}
            />
          </Field>
          {projectOptions === undefined ? (
            <Field
              {...fieldOf('hostId')}
              label="Host (optional)"
              hint="Where the project is, if Orca has more than one host."
            >
              <input
                {...aria(idOf('hostId'), problems.hostId, true)}
                className="field"
                value={draft.hostId}
                spellCheck={false}
                onChange={(event) => onChange({ hostId: event.target.value })}
              />
            </Field>
          ) : null}
          <Field
            {...fieldOf('nameTemplate')}
            label="Workspace name (optional)"
            hint="{title} becomes the card’s title."
          >
            <input
              {...aria(idOf('nameTemplate'), problems.nameTemplate, true)}
              className="field"
              value={draft.nameTemplate}
              placeholder="{title}"
              spellCheck={false}
              onChange={(event) => onChange({ nameTemplate: event.target.value })}
            />
          </Field>
        </>
      )}
      {isNew ? (
        <label className="choice form-switch">
          <input
            type="checkbox"
            role="switch"
            className="switch"
            checked={draft.enabled}
            onChange={(event) => onChange({ enabled: event.target.checked })}
          />
          <span>On: cards moved into {columnName} start it</span>
        </label>
      ) : null}
    </div>
  )
}
