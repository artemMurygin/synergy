import { useState } from 'react'
import { Dialog } from '@/components/ui/dialog'
import { SHOT_CAPTIONS, SHOTS_HINT } from '../model/site-monitor.labels'
import type { BlockShot } from '../model/site-monitor.schema'
import { useFreshShot } from '../model/use-fresh-shot'
import { ShotImage, shotSrc } from './ShotImage'

export interface BlockShotsProps {
  date: string
  cardId: string
  blockKey: string
  shots: { old: BlockShot; new: BlockShot }
}

type Side = 'old' | 'new'

/* Shot / Master: «было» and «стало» side by side, one under the other on a narrow screen. */
export function BlockShots({ date, cardId, blockKey, shots }: BlockShotsProps) {
  const fresh = useFreshShot(date, cardId)
  const [opened, setOpened] = useState<{ side: Side; url: string } | null>(null)
  const sides = (['old', 'new'] as const).filter((side) => shots[side] !== null)

  const open = async (side: Side): Promise<void> => {
    const shot = await fresh.ensureFresh(shots[side], { blockKey, side })
    if (shot && 'url' in shot) setOpened({ side, url: shot.url })
  }

  if (sides.length === 0) return null

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-col gap-3 sm:flex-row">
        {sides.map((side) => (
          <figure key={side} className="m-0 flex min-w-0 flex-1 flex-col overflow-hidden rounded-md border border-border bg-surface">
            <figcaption className="border-b border-border px-3 py-2 text-xs font-bold text-ink-60">{SHOT_CAPTIONS[side]}</figcaption>
            <ShotImage
              shot={shots[side]}
              alt={`${SHOT_CAPTIONS[side]}: ${blockKey}`}
              onOpen={() => void open(side)}
              onExpired={() => void fresh.refresh()}
              onLoaded={fresh.markLoaded}
            />
          </figure>
        ))}
      </div>
      <p className="text-xs text-ink-60">{SHOTS_HINT}</p>
      <Dialog open={opened !== null} onClose={() => setOpened(null)} title={opened ? SHOT_CAPTIONS[opened.side] : ''} className="sm:max-w-[min(1100px,100%)]">
        {opened ? <img src={shotSrc(opened.url)} alt={SHOT_CAPTIONS[opened.side]} className="w-full rounded-sm" /> : null}
      </Dialog>
    </div>
  )
}
