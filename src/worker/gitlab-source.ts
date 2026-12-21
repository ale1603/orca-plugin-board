import { isRecord } from '../shared/fields'
import {
  cleanLine,
  hitOf,
  isHostName,
  issueEndpoint,
  issueTarget,
  parseIssues,
  QUERY_MAX,
  searchEndpoint,
  SEARCH_MAX,
  type GitlabHit,
  type GitlabItem
} from '../shared/gitlab'
import { errorText } from './error-text'
import { UNEXPECTED } from './notices'
import { failure, type Failure, type StoragePort } from './storage-port'
import type { SystemPort } from './system-port'

const SETTINGS_KEY = 'settings'

export type SearchInput = { host: string; query: string; mine: boolean }
export type Found = { ok: true; items: GitlabHit[]; truncated: boolean }

// Finds issues through the GitLab CLI, which already holds the person's sign-in, and remembers the
// last search's issues (with their text) until they are imported. Nothing is ever written to
// GitLab.
export class GitlabSource {
  readonly #system: Pick<SystemPort, 'glab'>
  readonly #storage: StoragePort
  readonly #log: (message: string) => void
  readonly #found = new Map<string, GitlabItem>()

  constructor(
    system: Pick<SystemPort, 'glab'>,
    storage: StoragePort,
    log: (message: string) => void
  ) {
    this.#system = system
    this.#storage = storage
    this.#log = log
  }

  // The host of the last search that worked, so the dialog opens with it; empty when none.
  async host(): Promise<string> {
    try {
      const saved = await this.#storage.get(SETTINGS_KEY)
      return isRecord(saved) && typeof saved.host === 'string' && isHostName(saved.host)
        ? saved.host
        : ''
    } catch {
      return ''
    }
  }

  async search(input: SearchInput): Promise<Found | Failure> {
    const query = cleanLine(input.query, QUERY_MAX)
    const target = issueTarget(query)
    // An address brings its own host.
    const host = target?.host ?? input.host.trim()
    if (host !== '' && !isHostName(host)) {
      return failure('The GitLab host is not a valid host name.')
    }
    if (target === undefined && query === '' && !input.mine) {
      return failure('Type a search, paste an issue address, or choose Assigned to me.')
    }
    const endpoint = target ? issueEndpoint(target) : searchEndpoint(query, input.mine)
    let items: GitlabItem[]
    try {
      const answer = await this.#system.glab([
        'api',
        ...(host === '' ? [] : ['--hostname', host]),
        endpoint
      ])
      items = parseIssues(answer)
    } catch (error) {
      if (error instanceof SyntaxError) {
        return failure('GitLab answered with something that is not JSON.')
      }
      this.#log(`The GitLab search failed: ${errorText(error)}`)
      return failure(error instanceof Error ? error.message : UNEXPECTED)
    }
    this.#found.clear()
    for (const item of items) {
      this.#found.set(item.url, item)
    }
    if (host !== '') {
      await this.#remember(host)
    }
    return { ok: true, items: items.map(hitOf), truncated: items.length >= SEARCH_MAX }
  }

  // The issues of the last search, in the order asked; undefined when one is not among them.
  take(urls: readonly string[]): GitlabItem[] | undefined {
    const items: GitlabItem[] = []
    for (const url of urls) {
      const item = this.#found.get(url)
      if (item === undefined) {
        return undefined
      }
      items.push(item)
    }
    return items
  }

  async #remember(host: string): Promise<void> {
    try {
      if ((await this.host()) !== host) {
        await this.#storage.set(SETTINGS_KEY, { host })
      }
    } catch (error) {
      this.#log(`The GitLab host was not saved: ${errorText(error)}`)
    }
  }
}
