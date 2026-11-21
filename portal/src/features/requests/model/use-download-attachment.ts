import { useCallback, useState } from 'react'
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

/** Downloads an attachment of a request: asks for a short-lived link and follows it with a hidden anchor. */
export function useDownloadAttachment(requestId: string): UseDownloadAttachment {
  const [error, setError] = useState<AttachmentDownloadError | null>(null)
  const [pendingFileId, setPendingFileId] = useState<string | null>(null)

  const download = useCallback(
    async (fileId: string, name = 'файл') => {
      setError(null)
      setPendingFileId(fileId)
      try {
        const link = await requestAttachmentLink(requestId, fileId)
        const anchor = document.createElement('a')
        anchor.href = link.url
        anchor.rel = 'noopener'
        anchor.style.display = 'none'
        document.body.appendChild(anchor)
        anchor.click()
        anchor.remove()
      } catch (caught) {
        setError({ fileId, ...downloadAttachmentError(caught, name) })
      } finally {
        setPendingFileId(null)
      }
    },
    [requestId]
  )

  return { download, error, pendingFileId }
}
