import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useCallback } from 'react'
import type { ApiError } from '@/lib/errors'
import { deleteRequestAttachment } from './requests.api'
import { deleteAttachmentError } from './requests.errors'
import { MY_REQUESTS_KEY, requestQuery } from './requests.queries'

export interface UseDeleteRequestAttachment {
  /** Resolves true when the file is gone; `name` only feeds the error text. */
  remove: (fileId: string, name?: string) => Promise<boolean>
  error: { title: string; text: string } | null
  pendingFileId: string | null
}

interface DeleteAttachmentVariables {
  fileId: string
  name: string
}

/** Deletes an attachment of a request (author only); refreshes the request and the list on success. */
export function useDeleteRequestAttachment(requestId: string): UseDeleteRequestAttachment {
  const client = useQueryClient()
  const mutation = useMutation<void, ApiError, DeleteAttachmentVariables>({
    mutationFn: ({ fileId }) => deleteRequestAttachment(requestId, fileId),
    // the row stays "pending" until the refreshed request arrives
    onSuccess: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: requestQuery(requestId).queryKey }),
        client.invalidateQueries({ queryKey: MY_REQUESTS_KEY })
      ])
  })
  const { mutateAsync } = mutation

  const remove = useCallback(
    (fileId: string, name = 'файл') =>
      mutateAsync({ fileId, name }).then(
        () => true,
        () => false
      ),
    [mutateAsync]
  )

  return {
    remove,
    error: mutation.isError ? deleteAttachmentError(mutation.variables.name) : null,
    pendingFileId: mutation.isPending ? mutation.variables.fileId : null
  }
}
