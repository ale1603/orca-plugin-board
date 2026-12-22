import { t } from '../shared/i18n'
import { buildLaunchPrompt } from '../shared/launch-text'
import { nextToLaunch } from '../shared/queue'
import type { BoardData, Rule, Run, RunState } from '../shared/types'
import { describeFailure } from './launch-failure'
import { toHostError, type HostPort } from './host-port'
import { withState } from './run-update'
import { workspaceName } from './workspace-name'

export type LauncherDeps = {
  host: Pick<HostPort, 'agentLaunch' | 'workspaceCreate'>
  // Writes `next` over the stored run and resolves once it is durable, but only while that run
  // is still in state `expected`; false when it is not (dismissed or deleted meanwhile), and then
  // nothing was written. The check and the write must not be split by another command.
  record: (next: Run, expected: RunState) => Promise<boolean>
  loadDescription: (cardId: string) => Promise<string>
  now: () => number
}

type Started = { terminalId?: string; workspaceId: string }

async function start(
  host: LauncherDeps['host'],
  rule: Rule,
  title: string,
  prompt: string
): Promise<Started> {
  const { target, agent } = rule
  if (target.mode === 'existing') {
    const { terminalId } = await host.agentLaunch({
      workspaceId: target.workspaceId,
      agent,
      prompt
    })
    return { terminalId, workspaceId: target.workspaceId }
  }
  const name = workspaceName(target.nameTemplate, title)
  const { workspaceId } = await host.workspaceCreate({
    projectId: target.projectId,
    ...(target.hostId === undefined ? {} : { hostId: target.hostId }),
    ...(name === undefined ? {} : { name }),
    agent,
    prompt
  })
  return { workspaceId }
}

// Starts one queued run (spec §6). The run is stored as `launching` before Orca is called, so a
// crash leaves a trace and the run is never started again on its own: at most one host call per
// run. Nothing here retries.
export async function launchRun(run: Run, data: BoardData, deps: LauncherDeps): Promise<void> {
  if (run.state !== 'queued') {
    return
  }
  // shortcut: the rule, card and column are read once, before the description read and before the
  // compare-and-sets below, which re-check only the run's state and that the rule is on and free.
  // A rule edited in that window is launched with its old prompt, agent or target, and a rule turned
  // off and on again in it may still get "Rule disabled". Re-read them after the `launching` record
  // (and put the run back to `queued` if they changed) if that is ever seen.
  const column = data.columns.find((entry) => entry.id === run.columnId)
  const rule = column?.rules.find((entry) => entry.id === run.ruleId)
  const card = data.cards.find((entry) => entry.id === run.cardId)
  if (!rule?.enabled) {
    await deps.record(withState(run, 'dismissed', deps.now(), t('run.ruleDisabled')), 'queued')
    return
  }
  if (!column || !card) {
    await deps.record(withState(run, 'dismissed', deps.now(), t('run.cardRemoved')), 'queued')
    return
  }
  // Within `launchPromptCap`, which is not above the 4096 characters Orca accepts.
  const prompt = buildLaunchPrompt({
    rule,
    card,
    column,
    description: await deps.loadDescription(card.id)
  })
  const launching = withState(run, 'launching', deps.now())
  if (!(await deps.record(launching, 'queued'))) {
    return
  }
  let started: Started
  try {
    started = await start(deps.host, rule, card.title, prompt)
  } catch (error) {
    const failure = describeFailure(toHostError(error), rule)
    await deps.record(withState(launching, failure.state, deps.now(), failure.message), 'launching')
    return
  }
  await deps.record({ ...withState(launching, 'running', deps.now()), ...started }, 'launching')
}

// Starts everything that may start now: the oldest queued run of each rule that has none in
// flight, and then, as a run ends (or is dismissed) and frees its rule, the next of that rule.
// The rules go at the same time, each at its own pace, so a launch that is slow or never answers
// holds up its own rule only. `getData` must show what `record` wrote; each run is tried once per
// call, and the call ends when every launch it started has.
export async function launchQueued(getData: () => BoardData, deps: LauncherDeps): Promise<void> {
  const tried = new Set<string>()
  const lanes: Promise<void>[] = []
  const failures: unknown[] = []
  const scan = (): void => {
    for (const run of nextToLaunch(getData())) {
      if (!tried.has(run.id)) {
        tried.add(run.id)
        lanes.push(
          launchRun(run, getData(), deps)
            .then(scan)
            .catch((error: unknown) => void failures.push(error))
        )
      }
    }
  }
  scan()
  // Lanes are added while we wait: each one that ends may start the next run of its rule.
  for (let index = 0; index < lanes.length; index += 1) {
    await lanes[index]
  }
  if (failures.length > 0) {
    throw failures[0]
  }
}
