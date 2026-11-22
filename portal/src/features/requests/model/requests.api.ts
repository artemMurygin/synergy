import { authorizedRequest, authorizedUpload } from '@/features/auth'
import { apiUrl } from '@/lib/api-client'
import {
  downloadLinkSchema,
  pageSchema,
  requestSchema,
  storedFileSchema,
  type DownloadLink,
  type IdeaRequest,
  type StoredFile
} from '@/lib/schemas'
import type { RequestBody } from './requests.schema'

export const REQUESTS_PAGE_SIZE = 20

const requestsPageSchema = pageSchema(requestSchema)
export type RequestsPage = ReturnType<typeof requestsPageSchema.parse>

export function submitRequest(body: RequestBody): Promise<IdeaRequest> {
  return authorizedRequest('/portal/requests', { method: 'POST', body, schema: requestSchema })
}

export function listMyRequests(page: number): Promise<RequestsPage> {
  return authorizedRequest('/portal/requests/my', {
    query: { page, limit: REQUESTS_PAGE_SIZE },
    schema: requestsPageSchema
  })
}

export function getRequest(id: string): Promise<IdeaRequest> {
  return authorizedRequest(`/portal/requests/${id}`, { schema: requestSchema })
}

export interface UploadFileOptions {
  onProgress?: (fraction: number) => void
  signal?: AbortSignal
}

/** Uploads a file ahead of the request; the request later refers to it by id. */
export function uploadFile(file: File, { onProgress, signal }: UploadFileOptions = {}): Promise<StoredFile> {
  const form = new FormData()
  form.append('file', file)
  return authorizedUpload('/files', form, { schema: storedFileSchema, onProgress, signal })
}

export function deleteFile(fileId: string): Promise<void> {
  return authorizedRequest(`/files/${fileId}`, { method: 'DELETE' })
}

/** Asks the request API for a download link of an attachment; the url is made absolute. */
export async function requestAttachmentLink(requestId: string, fileId: string): Promise<DownloadLink> {
  const link = await authorizedRequest(`/portal/requests/${requestId}/attachments/${fileId}/download-link`, {
    method: 'POST',
    schema: downloadLinkSchema
  })
  return { ...link, url: /^https?:\/\//.test(link.url) ? link.url : apiUrl(link.url) }
}

export function deleteRequestAttachment(requestId: string, fileId: string): Promise<void> {
  return authorizedRequest(`/portal/requests/${requestId}/attachments/${fileId}`, { method: 'DELETE' })
}
