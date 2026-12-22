import { t } from '../shared/i18n'
import type { BoardRequests } from '../shared/protocol'
import { BoardStore } from './board-store'
import { coalescePosts } from './changed-posts'
import { errorText } from './error-text'
import type { HostPort } from './host-port'
import { unexpected } from './notices'
import type { OrcaWorker } from './orca-worker'
import { GitlabSource } from './gitlab-source'
import {
  checkSize,
  commandRequest,
  descriptionGetRequest,
  descriptionSetRequest,
  gitlabImportRequest,
  gitlabSearchRequest,
  loadRequest,
  noInput,
  noticeDismissRequest,
  RequestError,
  runOpenRequest
} from './request-input'
import { BoardService } from './service'
import type { SystemPort } from './system-port'

// Answers one panel request: the input is size-checked and parsed first; a refusal reaches the
// panel as it is, anything unexpected as a plain message (the stack goes to the plugin's log).
function answer<K extends keyof BoardRequests>(
  orca: OrcaWorker,
  name: K,
  parse: (raw: unknown) => BoardRequests[K]['input'],
  run: (input: BoardRequests[K]['input']) => Promise<BoardRequests[K]['output']>
): { dispose(): void } {
  return orca.panels.handle(name, async (raw) => {
    try {
      checkSize(raw)
      return await run(parse(raw))
    } catch (error) {
      if (error instanceof RequestError) {
        throw error
      }
      orca.log(`${name} failed: ${errorText(error)}`)
      throw new RequestError('action_failed', unexpected())
    }
  })
}

// Connects the service to Orca: the panel's requests, the host's events and the storage. Requests
// and events that arrive before the board has loaded wait for it.
export function wire(
  orca: OrcaWorker,
  host: HostPort,
  system: SystemPort
): { stop(): Promise<void> } {
  const epoch = crypto.randomUUID()
  const changes = coalescePosts((revision) =>
    orca.panels.post('board.changed', { epoch, revision })
  )
  const service = new BoardService({
    store: new BoardStore(orca.storage),
    host,
    system,
    changed: (revision) => changes.push(revision),
    log: (message) => orca.log(message),
    epoch
  })
  const gitlab = new GitlabSource(system, orca.storage, (message) => orca.log(message))
  const subscriptions = [
    answer(orca, 'board.load', loadRequest, (input) => service.load(input?.locale)),
    answer(orca, 'board.command', commandRequest, (request) => service.command(request)),
    answer(orca, 'board.description.get', descriptionGetRequest, async ({ cardId }) => {
      const read = await service.getDescription(cardId)
      if (!read.ok) {
        throw new RequestError('action_failed', read.error)
      }
      return { text: read.text }
    }),
    answer(orca, 'board.description.set', descriptionSetRequest, async (request) => {
      const { cardId, text, session, seq } = request
      const written = await service.setDescription(cardId, text, { session, seq })
      return written.ok
        ? { ok: true, applied: written.applied }
        : { ok: false, error: written.error }
    }),
    answer(orca, 'board.pickTargets', noInput, () => service.pickTargets()),
    answer(orca, 'board.run.open', runOpenRequest, async ({ runId }) => {
      const opened = await service.openRun(runId)
      if (!opened.ok) {
        throw new RequestError('action_failed', opened.error)
      }
      return null
    }),
    answer(orca, 'board.notices.dismiss', noticeDismissRequest, async ({ notice }) => {
      await service.dismissNotice(notice)
      return null
    }),
    answer(orca, 'board.gitlab.settings', noInput, async () => ({ host: await gitlab.host() })),
    answer(orca, 'board.gitlab.search', gitlabSearchRequest, async (request) => {
      const found = await gitlab.search(request)
      if (!found.ok) {
        throw new RequestError('action_failed', found.error)
      }
      return { items: found.items, truncated: found.truncated }
    }),
    answer(orca, 'board.gitlab.import', gitlabImportRequest, async ({ columnId, urls }) => {
      const items = gitlab.take(urls)
      if (items === undefined) {
        throw new RequestError('action_failed', t('gitlab.gone'))
      }
      const imported = await service.importIssues(columnId, items)
      if (!imported.ok) {
        throw new RequestError('action_failed', imported.error)
      }
      return { added: imported.added, skipped: imported.skipped, notice: imported.notice }
    }),
    orca.events.on('agent.status.changed', (event) => service.onAgentStatus(event)),
    orca.events.on('workspace.removed', (event) => service.onWorkspaceRemoved(event))
  ]
  void service.start()
  return {
    async stop() {
      for (const subscription of subscriptions) {
        subscription.dispose()
      }
      await service.stop()
      changes.flush()
    }
  }
}
