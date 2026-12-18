import MarkdownIt from 'markdown-it'
import { LIMITS } from '../shared/limits'

// A description's preview. Raw HTML is shown as text. Links and images are shown as text with their
// address next to them, never followed or loaded: the frame has no network, a link would navigate
// the panel itself, and an image could be fetched from anywhere the frame allows.
const md = new MarkdownIt({ html: false, linkify: false, typographer: false, breaks: true })

// Anything else (javascript:, data:, file:, relative paths) is not a link at all: it stays text.
const ALLOWED = /^(?:https?|mailto):/i
md.validateLink = (url) => ALLOWED.test(url)

const escape = md.utils.escapeHtml
const address = (url: string): string =>
  ` <span class="md-url">${escape(md.normalizeLinkText(url))}</span>`

// The addresses of the links being drawn; an autolink's text is its address, so it is not repeated.
let open: string[] = []

md.renderer.rules.link_open = (tokens, idx) => {
  const token = tokens[idx]
  open.push(token?.markup === 'autolink' ? '' : String(token?.attrGet('href') ?? ''))
  return '<span class="md-link">'
}

md.renderer.rules.link_close = () => {
  const url = open.pop()
  return url ? `</span>${address(url)}` : '</span>'
}

md.renderer.rules.image = (tokens, idx, options, env, renderer) => {
  const token = tokens[idx]
  const alt = renderer.renderInlineAsText(token?.children ?? [], options, env).trim()
  const src = String(token?.attrGet('src') ?? '')
  return `<span class="md-image">Image: ${alt ? escape(alt) : 'no description'}</span>${address(src)}`
}

// HTML for the preview of `text`. At most the longest description the worker stores is drawn, so
// one render stays quick whatever was pasted (a longer text is refused when it is saved anyway).
export function renderMarkdown(text: string): string {
  open = []
  return md.render(text.slice(0, LIMITS.description))
}
