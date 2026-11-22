import { describe, expect, it } from 'vitest'
import { ApiError } from '@/lib/errors'
import {
  attachmentCulprit,
  deleteAttachmentError,
  downloadAttachmentError,
  submitNotice,
  uploadFileError
} from './requests.errors'

const err = (status: number, code: string | null = null) => new ApiError('unexpected', 'x', status, code)

describe('uploadFileError', () => {
  it('415 says the content does not look like the type', () => {
    expect(uploadFileError(err(415), { kind: 'document', typeLabel: 'PDF' })).toMatch(/^Сервер не принял файл: содержимое не похоже на PDF/)
  })

  it('413 differs for a document and an image', () => {
    expect(uploadFileError(err(413), { kind: 'document', typeLabel: 'PDF' })).toBe('Больше 50 МБ. Сожмите файл или разделите на части')
    expect(uploadFileError(err(413), { kind: 'image', typeLabel: 'PNG' })).toBe('Больше 20 МБ. Уменьшите изображение и загрузите заново')
  })

  it('falls back to the message of the error', () => {
    expect(uploadFileError(new ApiError('unavailable', 'Сервер недоступен'), { kind: 'document', typeLabel: 'PDF' })).toBe('Сервер недоступен')
  })
})

describe('submitNotice', () => {
  it('404 and 410 give the file text and the "unavailable" banner', () => {
    for (const status of [404, 410]) {
      expect(submitNotice(err(status, 'PORTAL_ATTACHMENT_NOT_FOUND'))).toEqual({
        fileMessage: 'Файл больше недоступен. Уберите его и загрузите заново',
        banner: { title: 'Заявка не отправлена: один файл недоступен' }
      })
    }
  })

  it('409 PORTAL_ATTACHMENT_IN_USE gives the file text and the banner with a hint', () => {
    expect(submitNotice(err(409, 'PORTAL_ATTACHMENT_IN_USE'))).toEqual({
      fileMessage: 'Файл уже прикреплён к другой заявке. Уберите его и загрузите заново',
      banner: {
        title: 'Заявка не отправлена: один файл уже прикреплён к другой заявке',
        text: 'Уберите отмеченный файл и загрузите его заново — для каждой заявки файл загружается отдельно. Остальные поля и файлы сохранены.'
      }
    })
  })

  it('other errors have no file text', () => {
    expect(submitNotice(err(500))).toBeNull()
    expect(submitNotice(err(409, 'SOMETHING'))).toBeNull()
  })
})

describe('attachmentCulprit', () => {
  it('detects PORTAL_ATTACHMENT_* codes and 404/410 on submit', () => {
    expect(attachmentCulprit(err(409, 'PORTAL_ATTACHMENT_IN_USE'))).toBe(true)
    expect(attachmentCulprit(err(410, 'PORTAL_ATTACHMENT_GONE'))).toBe(true)
    expect(attachmentCulprit(err(404, 'PORTAL_ATTACHMENT_NOT_FOUND'))).toBe(true)
    expect(attachmentCulprit(err(404, 'REQUEST_NOT_FOUND'))).toBe(false)
    expect(attachmentCulprit(err(500))).toBe(false)
  })
})

describe('downloadAttachmentError', () => {
  it('410 says the file is deleted', () => {
    expect(downloadAttachmentError(err(410), 'акты.xlsx')).toEqual({ kind: 'deleted', message: 'файл удалён, скачать нельзя' })
  })

  it('other errors name the file', () => {
    expect(downloadAttachmentError(err(500), 'акты.xlsx')).toEqual({ kind: 'failed', message: 'Не удалось скачать «акты.xlsx»' })
  })
})

describe('deleteAttachmentError', () => {
  it('names the file and says it stayed', () => {
    expect(deleteAttachmentError('акты.xlsx')).toEqual({
      title: 'Не удалось удалить «акты.xlsx»',
      text: 'Файл остался в заявке. Проверьте соединение и попробуйте ещё раз.'
    })
  })
})
