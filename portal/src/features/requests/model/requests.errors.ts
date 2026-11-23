import { ApiError } from '@/lib/errors'

export type AttachmentKind = 'document' | 'image'

export interface UploadFileContext {
  kind: AttachmentKind
  /** Human name of the file type for the 415 text, e.g. "PDF". */
  typeLabel: string
}

/** Text at the file row for a failed upload. */
export function uploadFileError(error: ApiError, { kind, typeLabel }: UploadFileContext): string {
  if (error.status === 415) {
    return `Сервер не принял файл: содержимое не похоже на ${typeLabel}. Проверьте файл и загрузите заново`
  }
  if (error.status === 413) {
    return kind === 'image'
      ? 'Больше 20 МБ. Уменьшите изображение и загрузите заново'
      : 'Больше 50 МБ. Сожмите файл или разделите на части'
  }
  return error.message
}

export interface SubmitNotice {
  /** Text at the file row that caused the rejection. */
  fileMessage: string
  banner: { title: string; text?: string }
}

/** True when a rejected submit points at one of the attached files. */
export function attachmentCulprit(error: ApiError): boolean {
  if (error.code?.startsWith('PORTAL_ATTACHMENT_')) return true
  return false
}

/** Texts for a submit rejected because of an attached file; null for any other error. */
export function submitNotice(error: ApiError): SubmitNotice | null {
  if (error.code === 'PORTAL_ATTACHMENT_IN_USE') {
    return {
      fileMessage: 'Файл уже прикреплён к другой заявке. Уберите его и загрузите заново',
      banner: {
        title: 'Заявка не отправлена: один файл уже прикреплён к другой заявке',
        text: 'Уберите отмеченный файл и загрузите его заново — для каждой заявки файл загружается отдельно. Остальные поля и файлы сохранены.'
      }
    }
  }
  if (attachmentCulprit(error) && (error.status === 404 || error.status === 410)) {
    return {
      fileMessage: 'Файл больше недоступен. Уберите его и загрузите заново',
      banner: { title: 'Заявка не отправлена: один файл недоступен' }
    }
  }
  return null
}

export type DownloadFailure = { kind: 'deleted' | 'failed'; message: string }

export function downloadAttachmentError(error: unknown, name: string): DownloadFailure {
  if (error instanceof ApiError && error.status === 410) {
    return { kind: 'deleted', message: 'файл удалён, скачать нельзя' }
  }
  return { kind: 'failed', message: `Не удалось скачать «${name}»` }
}

export function deleteAttachmentError(name: string): { title: string; text: string } {
  return {
    title: `Не удалось удалить «${name}»`,
    text: 'Файл остался в заявке. Проверьте соединение и попробуйте ещё раз.'
  }
}
