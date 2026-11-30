import {
  LINK_ADDED_PREFIX,
  LINK_HOME_LABEL,
  LINK_NO_ADDRESS_LABEL,
  LINK_REMOVED_PREFIX,
  isHomeHref,
  quoteLinkText
} from '../model/site-monitor.labels'
import type { ChangeBlock } from '../model/site-monitor.schema'
import { DiffLine } from './DiffLines'

function Address({ href, tone }: { href: string; tone?: string }) {
  if (href === '') return <span className="text-xs text-ink-60">{LINK_NO_ADDRESS_LABEL}</span>
  return (
    <>
      <span className={`min-w-0 max-w-full break-all font-mono text-xs ${tone ?? ''}`}>{href}</span>
      {isHomeHref(href) ? <span className="text-xs text-ink-60">{LINK_HOME_LABEL}</span> : null}
    </>
  )
}

function LinkRow({ kind, prefix, link }: { kind: 'removed' | 'added'; prefix: string; link: { text: string; href: string } }) {
  return (
    <DiffLine kind={kind}>
      <span className="flex min-w-0 flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
        <span>{prefix}</span>
        {link.text ? <span className="min-w-0 max-w-full break-words [overflow-wrap:anywhere]">{quoteLinkText(link.text)}</span> : null}
        <Address href={link.href} />
      </span>
    </DiffLine>
  )
}

export function LinkChanges({ links }: { links: NonNullable<ChangeBlock['links']> }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      {links.pairs.map((pair, index) => (
        <div
          key={`${pair.text}${String(index)}`}
          className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1 rounded-sm bg-surface-alt px-3 py-[7px]"
        >
          <span className="min-w-0 max-w-full break-words text-sm font-semibold text-ink [overflow-wrap:anywhere]">{quoteLinkText(pair.text)}</span>
          <Address href={pair.old} tone="text-brand-red-hover" />
          <span aria-hidden="true" className="text-ink-60">→</span>
          <Address href={pair.new} tone="font-semibold text-success" />
        </div>
      ))}
      {links.removed.map((link, index) => (
        <LinkRow key={`r${String(index)}`} kind="removed" prefix={LINK_REMOVED_PREFIX} link={link} />
      ))}
      {links.added.map((link, index) => (
        <LinkRow key={`a${String(index)}`} kind="added" prefix={LINK_ADDED_PREFIX} link={link} />
      ))}
    </div>
  )
}
