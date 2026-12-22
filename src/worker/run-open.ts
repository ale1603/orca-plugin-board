import { t } from '../shared/i18n'
import type { BoardData } from '../shared/types'
import { errorText } from './error-text'
import type { HostPort } from './host-port'

export type OpenReply = { ok: true } | { ok: false; error: string }

// Shows a run's agent in Orca: its terminal, else (a run in its own new workspace) its workspace.
// It changes nothing on the board, so a read-only board may do it.
export async function openRun(
  host: HostPort,
  data: BoardData,
  runId: string,
  log: (message: string) => void
): Promise<OpenReply> {
  const run = data.runs.find((entry) => entry.id === runId)
  const { terminalId, workspaceId } = run ?? {}
  if (terminalId === undefined && workspaceId === undefined) {
    return { ok: false, error: t('run.openNone') }
  }
  try {
    if (terminalId !== undefined) {
      await host.terminalFocus({ terminalId })
    } else if (workspaceId !== undefined) {
      await host.workspaceOpen({ workspaceId })
    }
    return { ok: true }
  } catch (error) {
    log(`The run was not shown: ${errorText(error)}`)
    return { ok: false, error: t('run.openFailed') }
  }
}
