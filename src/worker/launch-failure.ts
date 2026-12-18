import { cutToLine } from '../shared/launch-text'
import { LIMITS } from '../shared/limits'
import type { Rule } from '../shared/types'
import type { HostError } from './host-port'

export type Failure = { state: 'failed' | 'unknown'; message: string }

// After these Orca may already have acted, so the agent may be running: never offer them as a
// plain failure.
const MAYBE_STARTED = new Set(['timeout', 'cancelled', 'unavailable', 'invalid_reply'])

const retryText = (ms: number | undefined): string =>
  ms === undefined ? 'Retry in a moment.' : `Retry in ${Math.max(1, Math.ceil(ms / 1000))} s.`

// Orca names a gone workspace, project or agent only in its message ("no workspace has this
// id", "no project has this id", "unknown agent"), so those are told apart by it.
export function describeFailure(error: HostError, rule: Pick<Rule, 'agent'>): Failure {
  const { code, message } = error
  if (MAYBE_STARTED.has(code)) {
    return {
      state: 'unknown',
      message: `Orca did not confirm whether the agent started (${code}). Check Orca, then retry if it did not.`
    }
  }
  if (code === 'not_permitted' || code === 'capability_denied') {
    return {
      state: 'failed',
      message:
        "Orca did not allow this plugin to start agents. Check the plugin's permissions in Orca, then retry."
    }
  }
  if (code === 'rate_limited') {
    return {
      state: 'failed',
      message: `Orca is limiting how fast the plugin may call it. ${retryText(error.retryAfterMs)}`
    }
  }
  if (/unknown agent/i.test(message)) {
    return {
      state: 'failed',
      message: `Orca does not know the agent "${cutToLine(rule.agent, LIMITS.agentId)}". Fix the agent in the rule, then retry.`
    }
  }
  if (/setup script needs a decision/i.test(message)) {
    return {
      state: 'failed',
      message:
        "This project's setup script needs a decision in Orca. Create a workspace in that project from Orca once and choose what to do with the script, then retry."
    }
  }
  if (/no workspace has this id/i.test(message)) {
    return {
      state: 'failed',
      message:
        'The workspace of this rule no longer exists. Pick another one in the rule, then retry.'
    }
  }
  if (/no project has this id/i.test(message)) {
    return {
      state: 'failed',
      message:
        'The project of this rule no longer exists. Pick another one in the rule, then retry.'
    }
  }
  return { state: 'failed', message: `Orca could not start the agent: ${cutToLine(message, 150)}` }
}
