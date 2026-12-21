import { LINK_REF_MAX, LINK_URL_MAX } from './card-link'
import { isRecord } from './fields'
import { cut } from './launch-text'
import { LIMITS } from './limits'

// What the panel sees of an issue; the worker keeps the description until the issue is imported.
export type GitlabHit = { url: string; ref: string; title: string; labels: string[] }
export type GitlabItem = GitlabHit & { description: string }

// At most this many issues come back from one search.
export const SEARCH_MAX = 20
export const QUERY_MAX = 300
export const HOST_MAX = 255

// Control characters and text-direction marks, which the board's fields refuse: text that comes
// from GitLab is cleaned of them, not refused.
const UNSAFE = /[\p{Cc}\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu

export const cleanLine = (value: string, max: number): string =>
  cut(value.replace(UNSAFE, ' ').replace(/\s+/g, ' ').trim(), max)

// Newlines and tabs stay.
export const cleanText = (value: string, max: number): string =>
  cut(
    value
      .replace(/\r\n?/g, '\n')
      .replace(UNSAFE, (char) => (char === '\n' || char === '\t' ? char : ' '))
      .trim(),
    max
  )

// A host name with an optional port, as `glab --hostname` takes it.
export const isHostName = (value: string): boolean =>
  value.length <= HOST_MAX && /^[A-Za-z0-9][A-Za-z0-9.-]*(:\d{1,5})?$/.test(value)

// A pasted issue address: https://host/group/project/-/issues/12 (or .../-/work_items/12).
const ISSUE_URL = /^https?:\/\/([^/\s]+)\/(\S+?)\/-\/(?:issues|work_items)\/(\d+)(?:[?#]\S*)?$/

export type IssueTarget = { host: string; project: string; iid: number }

export function issueTarget(text: string): IssueTarget | undefined {
  const found = ISSUE_URL.exec(text.trim())
  const iid = Number(found?.[3])
  return found?.[1] && found[2] && Number.isSafeInteger(iid)
    ? { host: found[1], project: decodeURIComponent(found[2]), iid }
    : undefined
}

// The API paths `glab api` is asked for. A search is always for open issues, newest first.
export const issueEndpoint = (target: IssueTarget): string =>
  `projects/${encodeURIComponent(target.project)}/issues/${target.iid}`

export function searchEndpoint(query: string, mine: boolean): string {
  const params = [
    mine ? 'scope=assigned_to_me' : 'scope=all',
    'state=opened',
    'order_by=updated_at',
    `per_page=${SEARCH_MAX}`,
    ...(query === '' ? [] : [`search=${encodeURIComponent(query)}`])
  ]
  return `issues?${params.join('&')}`
}

const text = (value: unknown): string => (typeof value === 'string' ? value : '')

function webAddress(value: unknown): string | undefined {
  const url = text(value)
  try {
    const { protocol } = new URL(url)
    return url.length <= LINK_URL_MAX && (protocol === 'https:' || protocol === 'http:')
      ? url
      : undefined
  } catch {
    return undefined
  }
}

// One issue of GitLab's answer; what has no usable address is left out.
export function parseIssue(raw: unknown): GitlabItem | undefined {
  if (!isRecord(raw)) {
    return undefined
  }
  const url = webAddress(raw.web_url)
  const full = isRecord(raw.references) ? text(raw.references.full) : ''
  const ref = cleanLine(full || (typeof raw.iid === 'number' ? `#${raw.iid}` : ''), LINK_REF_MAX)
  if (url === undefined || ref === '') {
    return undefined
  }
  const labels = Array.isArray(raw.labels)
    ? raw.labels.map((label) => cleanLine(text(label), 60)).filter((label) => label !== '')
    : []
  return {
    url,
    ref,
    title: cleanLine(text(raw.title), LIMITS.title) || ref,
    labels: labels.slice(0, 20),
    description: cleanText(text(raw.description), LIMITS.description)
  }
}

// GitLab's answer to a search (a list) or to one issue (an object).
export function parseIssues(json: string): GitlabItem[] {
  const parsed: unknown = JSON.parse(json)
  return (Array.isArray(parsed) ? parsed : [parsed]).flatMap((entry) => {
    const item = parseIssue(entry)
    return item === undefined ? [] : [item]
  })
}

export const hitOf = ({ url, ref, title, labels }: GitlabItem): GitlabHit => ({
  url,
  ref,
  title,
  labels
})
