import type { BoardRequests } from '../shared/protocol'
import { BoardStore } from './board-store'
import { coalescePosts } from './changed-posts'
import { errorText } from './error-text'
import type { HostPort } from './host-port'
import { UNEXPECTED } from './notices'
import type { OrcaWorker } from './orca-worker'
import {
  checkSize,
  commandRequest,
  descriptionGetRequest,
  descriptionSetRequest,
  noInput,
  noticeDismissRequest,
  RequestError
} from './request-input'
import { BoardService } from './service'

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
      throw new RequestError('action_failed', UNEXPECTED)
    }
  })
}

// Connects the service to Orca: the panel's requests, the host's events and the storage. Requests
// and events that arrive before the board has loaded wait for it.
export function wire(orca: OrcaWorker, host: HostPort): { stop(): Promise<void> } {
  const epoch = crypto.randomUUID()
  const changes = coalescePosts((revision) =>
    orca.panels.post('board.changed', { epoch, revision })
  )
  const service = new BoardService({
    store: new BoardStore(orca.storage),
    host,
    changed: (revision) => changes.push(revision),
    log: (message) => orca.log(message),
    epoch
  })
  const subscriptions = [
    answer(orca, 'board.load', noInput, () => service.load()),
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
    answer(orca, 'board.notices.dismiss', noticeDismissRequest, async ({ notice }) => {
      await service.dismissNotice(notice)
      return null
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
