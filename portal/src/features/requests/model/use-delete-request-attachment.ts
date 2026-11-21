import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useState } from 'react'
import { deleteRequestAttachment } from './requests.api'
import { deleteAttachmentError } from './requests.errors'
import { MY_REQUESTS_KEY, requestQuery } from './requests.queries'

export interface UseDeleteRequestAttachment {
  /** Resolves true when the file is gone; `name` only feeds the error text. */
  remove: (fileId: string, name?: string) => Promise<boolean>
  error: { title: string; text: string } | null
  pendingFileId: string | null
}

/** Deletes an attachment of a request (author only); refreshes the request and the list on success. */
export function useDeleteRequestAttachment(requestId: string): UseDeleteRequestAttachment {
  const client = useQueryClient()
  const [error, setError] = useState<UseDeleteRequestAttachment['error']>(null)
  const [pendingFileId, setPendingFileId] = useState<string | null>(null)

  const remove = useCallback(
    async (fileId: string, name = 'файл') => {
      setError(null)
      setPendingFileId(fileId)
      try {
        await deleteRequestAttachment(requestId, fileId)
      } catch {
        setError(deleteAttachmentError(name))
        setPendingFileId(null)
        return false
      }
      await Promise.all([
        client.invalidateQueries({ queryKey: requestQuery(requestId).queryKey }),
        client.invalidateQueries({ queryKey: MY_REQUESTS_KEY })
      ])
      setPendingFileId(null)
      return true
    },
    [client, requestId]
  )

  return { remove, error, pendingFileId }
}
