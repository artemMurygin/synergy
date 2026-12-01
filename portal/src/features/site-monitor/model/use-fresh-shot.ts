import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useRef } from 'react'
import type { BlockShot, ChangeCard } from './site-monitor.schema'
import { cardQuery } from './site-monitor.queries'

/** A signed link with less time left than this is replaced before it is shown. */
export const SHOT_REFRESH_MARGIN_MS = 60_000

/** Where a shot sits in a card: its block and the side; used to find the same shot in a reloaded card. */
export interface ShotRef {
  blockKey: string
  side: 'old' | 'new'
}

export interface FreshShot {
  /** Returns the shot as is, or, when its link expires in under 60 s, the same shot from a reloaded card. */
  ensureFresh: (shot: BlockShot, ref: ShotRef) => Promise<BlockShot>
  /** Reloads the card after an `<img>` error; at most one retry in a row. Resolves true when a reload was made. */
  refresh: () => Promise<boolean>
  /** Call on `<img>` load: the next error may retry again. */
  markLoaded: () => void
}

export function useFreshShot(date: string, cardId: string): FreshShot {
  const client = useQueryClient()
  const retried = useRef(false)

  const reload = useCallback(async (): Promise<ChangeCard> => {
    const options = cardQuery(date, cardId)
    await client.invalidateQueries({ queryKey: options.queryKey, refetchType: 'none' })
    return client.fetchQuery({ ...options, staleTime: 0 })
  }, [client, date, cardId])

  const ensureFresh = useCallback(
    async (shot: BlockShot, ref: ShotRef): Promise<BlockShot> => {
      if (!shot || !('url' in shot)) return shot
      if (new Date(shot.expiresAt).getTime() - Date.now() >= SHOT_REFRESH_MARGIN_MS) return shot
      const card = await reload()
      return card.blocks.find((block) => block.key === ref.blockKey)?.shots[ref.side] ?? shot
    },
    [reload]
  )

  const refresh = useCallback(async (): Promise<boolean> => {
    if (retried.current) return false
    retried.current = true
    await reload()
    return true
  }, [reload])

  const markLoaded = useCallback(() => {
    retried.current = false
  }, [])

  return { ensureFresh, refresh, markLoaded }
}
