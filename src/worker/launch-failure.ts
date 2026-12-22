import { t } from '../shared/i18n'
import { cutToLine } from '../shared/launch-text'
import { LIMITS } from '../shared/limits'
import type { Rule } from '../shared/types'
import type { HostError } from './host-port'

export type Failure = { state: 'failed' | 'unknown'; message: string }

// After these Orca may already have acted, so the agent may be running: never offer them as a
// plain failure.
const MAYBE_STARTED = new Set(['timeout', 'cancelled', 'unavailable', 'invalid_reply'])

const retryText = (ms: number | undefined): string =>
  ms === undefined
    ? t('launch.retryLater')
    : t('launch.retryIn', { s: Math.max(1, Math.ceil(ms / 1000)) })

// Orca names a gone workspace, project or agent only in its message ("no workspace has this
// id", "no project has this id", "unknown agent"), so those are told apart by it.
export function describeFailure(error: HostError, rule: Pick<Rule, 'agent'>): Failure {
  const { code, message } = error
  if (MAYBE_STARTED.has(code)) {
    return {
      state: 'unknown',
      message: t('launch.unknown', { code })
    }
  }
  if (code === 'not_permitted' || code === 'capability_denied') {
    return {
      state: 'failed',
      message: t('launch.notPermitted')
    }
  }
  if (code === 'rate_limited') {
    return {
      state: 'failed',
      message: t('launch.rateLimited', { retry: retryText(error.retryAfterMs) })
    }
  }
  if (/unknown agent/i.test(message)) {
    return {
      state: 'failed',
      message: t('launch.unknownAgent', { agent: cutToLine(rule.agent, LIMITS.agentId) })
    }
  }
  if (/setup script needs a decision/i.test(message)) {
    return {
      state: 'failed',
      message: t('launch.setupScript')
    }
  }
  if (/no workspace has this id/i.test(message)) {
    return {
      state: 'failed',
      message: t('launch.noWorkspace')
    }
  }
  if (/no project has this id/i.test(message)) {
    return {
      state: 'failed',
      message: t('launch.noProject')
    }
  }
  return { state: 'failed', message: t('launch.failed', { reason: cutToLine(message, 150) }) }
}
