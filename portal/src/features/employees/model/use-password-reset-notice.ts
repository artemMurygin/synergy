import { useState } from 'react'
import { useQueryClient, type QueryKey } from '@tanstack/react-query'
import type { PasswordResetNotice } from './password-reset.errors'

interface ShownNotice {
  notice: PasswordResetNotice
  /** `dataUpdatedAt` of the requests query when the notice appeared. */
  shownAt: number
}

/**
 * The notice of a failed rejection, tied to the requests data it was shown over: the next data
 * update (a successful action, a focus refetch) hides it, and `show(null)` drops it explicitly.
 */
export function usePasswordResetNotice(queryKey: QueryKey, dataUpdatedAt: number): [PasswordResetNotice | null, (notice: PasswordResetNotice | null) => void] {
  const client = useQueryClient()
  const [shown, setShown] = useState<ShownNotice | null>(null)
  // read at call time: the 409 refetch finishes before the notice arrives, a render-time value would be stale
  const show = (notice: PasswordResetNotice | null) =>
    setShown(notice === null ? null : { notice, shownAt: client.getQueryState(queryKey)?.dataUpdatedAt ?? 0 })
  return [shown !== null && shown.shownAt === dataUpdatedAt ? shown.notice : null, show]
}
