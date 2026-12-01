import { useSyncExternalStore } from 'react'

export const NARROW_QUERY = '(max-width: 639.98px)'

const media = (): MediaQueryList | null => (typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(NARROW_QUERY) : null)

function subscribe(onChange: () => void): () => void {
  const list = media()
  if (!list) return () => {}
  list.addEventListener('change', onChange)
  return () => list.removeEventListener('change', onChange)
}

const getSnapshot = (): boolean => media()?.matches ?? false

/** The phone layout of the report (below the `sm` breakpoint, 640px); false where matchMedia is missing. */
export function useIsNarrow(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, () => false)
}
