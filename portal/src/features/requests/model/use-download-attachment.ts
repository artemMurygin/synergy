import { useMutation } from '@tanstack/react-query'
import { useCallback } from 'react'
import type { ApiError } from '@/lib/errors'
import { requestAttachmentLink } from './requests.api'
import { downloadAttachmentError, type DownloadFailure } from './requests.errors'

export interface AttachmentDownloadError extends DownloadFailure {
  fileId: string
}

export interface UseDownloadAttachment {
  /** `name` only feeds the error text. */
  download: (fileId: string, name?: string) => Promise<void>
  error: AttachmentDownloadError | null
  pendingFileId: string | null
}

interface DownloadVariables {
  fileId: string
  name: string
}

function follow(url: string) {
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.rel = 'noopener'
  anchor.style.display = 'none'
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
}

/** Downloads an attachment of a request: asks for a short-lived link and follows it with a hidden anchor. */
export function useDownloadAttachment(requestId: string): UseDownloadAttachment {
  const mutation = useMutation<void, ApiError, DownloadVariables>({
    mutationFn: async ({ fileId }) => {
      const link = await requestAttachmentLink(requestId, fileId)
      follow(link.url)
    }
  })
  const { mutateAsync } = mutation

  const download = useCallback(
    (fileId: string, name = 'файл') =>
      mutateAsync({ fileId, name }).then(
        () => undefined,
        () => undefined
      ),
    [mutateAsync]
  )

  return {
    download,
    error: mutation.isError
      ? { fileId: mutation.variables.fileId, ...downloadAttachmentError(mutation.error, mutation.variables.name) }
      : null,
    pendingFileId: mutation.isPending ? mutation.variables.fileId : null
  }
}
