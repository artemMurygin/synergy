export type LinkPart = { kind: 'text' | 'link'; value: string; href?: string; label?: string }

const URL_PATTERN = /https?:\/\/[^\s<>"«»]+/g
const TRAILING = /[.,;:)»]+$/
const LABEL_MAX = 40

function labelOf(href: string): string {
  const bare = href.replace(/^https?:\/\//, '')
  return bare.length > LABEL_MAX ? `${bare.slice(0, LABEL_MAX)}…` : bare
}

/** Splits text into plain parts and http(s) links; trailing punctuation stays text, other schemes are never links. */
export function splitLinks(text: string): LinkPart[] {
  const parts: LinkPart[] = []
  let last = 0
  const push = (value: string) => {
    if (value !== '') parts.push({ kind: 'text', value })
  }
  for (const match of text.matchAll(URL_PATTERN)) {
    const start = match.index
    const raw = match[0]
    const href = raw.replace(TRAILING, '')
    if (href === '' || /^https?:\/\/$/.test(href)) continue
    push(text.slice(last, start))
    parts.push({ kind: 'link', value: href, href, label: labelOf(href) })
    push(raw.slice(href.length))
    last = start + raw.length
  }
  push(text.slice(last))
  return parts
}
