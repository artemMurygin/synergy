import { shotUnavailableLabel } from '../model/site-monitor.labels'
import type { BlockShot } from '../model/site-monitor.schema'

/** Shot links are signed and need no authorization: the image is loaded straight from the API address. */
export function shotSrc(url: string): string {
  const base = (import.meta.env.VITE_API_URL ?? 'http://localhost:3000').replace(/\/$/, '')
  return `${base}${url}`
}

export interface ShotImageProps {
  shot: BlockShot
  alt: string
  /** Click on the picture: open the full size. */
  onOpen?: () => void
  /** The picture failed to load (an expired link): the card is reloaded for a fresh one. */
  onExpired?: () => void
  onLoaded?: () => void
}

/* Shot / Master body: the picture on surface-alt, or the reason in place of it (frame U3NoiW). */
export function ShotImage({ shot, alt, onOpen, onExpired, onLoaded }: ShotImageProps) {
  if (!shot) return null
  if ('unavailable' in shot) {
    return (
      <div className="flex min-h-[180px] flex-col items-center justify-center gap-2 bg-surface-alt p-5 text-center max-sm:min-h-24 max-sm:p-3">
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="size-[22px] text-ink-40">
          <rect x="3" y="3" width="18" height="18" rx="2" />
          <circle cx="9" cy="9" r="1.5" />
          <path d="m21 15-4-4L5 21M3 3l18 18" />
        </svg>
        <p className="text-xs leading-[1.4] text-ink-60">{shotUnavailableLabel(shot.unavailable)}</p>
      </div>
    )
  }
  return (
    <button type="button" aria-label={alt} onClick={onOpen} className="flex max-h-[360px] w-full cursor-zoom-in justify-center overflow-hidden bg-surface-alt">
      <img src={shotSrc(shot.url)} alt={alt} onError={onExpired} onLoad={onLoaded} className="max-h-[360px] w-full object-contain object-top" />
    </button>
  )
}
