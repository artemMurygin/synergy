import { formatFileSize } from '@/lib/format'
import type { AttachmentKind } from './requests.errors'

export const MAX_DOCUMENT_MB = 50
export const MAX_IMAGE_MB = 20
export const MAX_ATTACHMENTS = 10

const DOCUMENT_EXTENSIONS = ['xlsx', 'xls', 'csv', 'docx', 'doc', 'pdf', 'txt']
const IMAGE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'webp']

export const ACCEPT = [...DOCUMENT_EXTENSIONS, ...IMAGE_EXTENSIONS].map((ext) => `.${ext}`).join(',')

const MB = 1024 * 1024

/** Kind of a file by its extension; null when the format is not accepted. */
export function kindOfFile(name: string): AttachmentKind | null {
  const dot = name.lastIndexOf('.')
  if (dot < 0) return null
  const ext = name.slice(dot + 1).toLowerCase()
  if (DOCUMENT_EXTENSIONS.includes(ext)) return 'document'
  if (IMAGE_EXTENSIONS.includes(ext)) return 'image'
  return null
}

export interface RejectedFile {
  name: string
  reason: string
}

export interface PrecheckResult {
  accepted: File[]
  rejected: RejectedFile[]
}

/** Client-side check before upload; the server stays the source of truth. */
export function precheck(files: readonly File[], currentCount: number): PrecheckResult {
  const accepted: File[] = []
  const rejected: RejectedFile[] = []
  for (const file of files) {
    const kind = kindOfFile(file.name)
    if (kind === null) {
      rejected.push({
        name: file.name,
        reason: 'такой формат не подходит. Подойдут Excel, Word, PDF, CSV, TXT и изображения PNG, JPG, WEBP'
      })
      continue
    }
    const limitMb = kind === 'image' ? MAX_IMAGE_MB : MAX_DOCUMENT_MB
    if (file.size > limitMb * MB) {
      rejected.push({
        name: file.name,
        reason: `${formatFileSize(file.size)}, а можно до ${String(limitMb)} МБ. Сожмите файл или разделите на части`
      })
      continue
    }
    if (currentCount + accepted.length >= MAX_ATTACHMENTS) {
      rejected.push({
        name: file.name,
        reason: `Прикреплено ${String(MAX_ATTACHMENTS)} файлов из ${String(MAX_ATTACHMENTS)}. Уберите файл, чтобы добавить другой`
      })
      continue
    }
    accepted.push(file)
  }
  return { accepted, rejected }
}
