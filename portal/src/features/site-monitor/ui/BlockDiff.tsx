import {
  BLOCK_KIND_LABELS,
  SECTION_TITLES,
  imagesLabel,
  linesLabel,
  linksLabel
} from '../model/site-monitor.labels'
import type { ChangeBlock } from '../model/site-monitor.schema'
import { blockImages } from '../model/block-images'
import { BlockShots } from './BlockShots'
import { DiffLines } from './DiffLines'
import { ImageChanges } from './ImageChanges'
import { LinkChanges } from './LinkChanges'

export interface BlockDiffProps {
  date: string
  cardId: string
  block: ChangeBlock
}

function SubTitle({ children }: { children: string }) {
  return <h4 className="mt-1 text-xs font-bold tracking-[0.03em] text-ink-60">{children}</h4>
}

export function BlockDiff({ date, cardId, block }: BlockDiffProps) {
  const links = block.links
  const linksCount = links ? links.pairs.length + links.removed.length + links.added.length : 0
  const images = blockImages(block.images)
  const stat = [
    block.text ? `${linesLabel(block.text.removedTotal)} было · ${String(block.text.addedTotal)} стало` : null,
    linksCount > 0 ? linksLabel(linksCount) : null
  ].filter(Boolean)
  const hasShots = block.shots.old !== null || block.shots.new !== null

  return (
    <section className="overflow-hidden min-w-0 rounded-md border border-border" aria-label={block.title}>
      <header className="flex flex-wrap items-center gap-x-2.5 gap-y-1 bg-surface-alt px-3.5 py-2.5 max-sm:px-3">
        <h3 className="text-[15px] font-bold text-ink">{block.title}</h3>
        <span className="rounded-pill bg-surface-sunken px-2 py-0.5 text-xs text-ink-80">{BLOCK_KIND_LABELS[block.kind]}</span>
        {block.label ? <span className="text-xs text-ink-60">{block.label}</span> : null}
        {block.heading && block.heading !== block.title ? <span className="text-xs text-ink-60">{block.heading}</span> : null}
        <span className="ml-auto text-xs text-ink-60">{stat.join(' · ')}</span>
      </header>
      <div className="flex min-w-0 flex-col gap-1.5 p-3.5 max-sm:p-3">
        {block.text ? <DiffLines text={block.text} /> : null}
        {block.text === null && block.preview ? <p className="text-sm text-ink-80">{block.preview}</p> : null}
        {links && linksCount > 0 ? (
          <>
            <SubTitle>{SECTION_TITLES.links}</SubTitle>
            <LinkChanges links={links} />
          </>
        ) : null}
        {images && 'total' in images && images.total > 0 ? (
          <p className="text-sm text-ink-80">{imagesLabel(images.total)}</p>
        ) : null}
        {images && 'removed' in images ? <ImageChanges images={images} /> : null}
        {hasShots ? (
          <>
            <SubTitle>{SECTION_TITLES.shots}</SubTitle>
            <BlockShots date={date} cardId={cardId} blockKey={block.key} shots={block.shots} />
          </>
        ) : null}
      </div>
    </section>
  )
}
