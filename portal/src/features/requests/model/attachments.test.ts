import { describe, expect, it } from 'vitest'
import { formatFileSize } from '@/lib/format'
import { ACCEPT, kindOfFile, MAX_ATTACHMENTS, MAX_DOCUMENT_MB, MAX_IMAGE_MB, precheck } from './attachments'

const MB = 1024 * 1024
const file = (name: string, size = 1000) => ({ name, size }) as File

describe('constants', () => {
  it('match the spec', () => {
    expect(MAX_DOCUMENT_MB).toBe(50)
    expect(MAX_IMAGE_MB).toBe(20)
    expect(MAX_ATTACHMENTS).toBe(10)
    expect(ACCEPT).toBe('.xlsx,.xls,.csv,.docx,.doc,.pdf,.txt,.png,.jpg,.jpeg,.webp')
  })
})

describe('kindOfFile', () => {
  it('splits documents and images by extension, case-insensitive', () => {
    expect(kindOfFile('a.pdf')).toBe('document')
    expect(kindOfFile('a.XLSX')).toBe('document')
    expect(kindOfFile('a.JPG')).toBe('image')
    expect(kindOfFile('a.webp')).toBe('image')
    expect(kindOfFile('a.svg')).toBeNull()
    expect(kindOfFile('a.gif')).toBeNull()
    expect(kindOfFile('noext')).toBeNull()
  })
})

describe('precheck', () => {
  it('rejects svg and gif with the format text', () => {
    const { accepted, rejected } = precheck([file('a.svg'), file('b.gif')], 0)
    expect(accepted).toEqual([])
    expect(rejected).toEqual([
      { name: 'a.svg', reason: 'такой формат не подходит. Подойдут Excel, Word, PDF, CSV, TXT и изображения PNG, JPG, WEBP' },
      { name: 'b.gif', reason: 'такой формат не подходит. Подойдут Excel, Word, PDF, CSV, TXT и изображения PNG, JPG, WEBP' }
    ])
  })

  it('accepts an upper-case .JPG', () => {
    const f = file('PHOTO.JPG')
    expect(precheck([f], 0).accepted).toEqual([f])
  })

  it('rejects a 21 MB image and a 51 MB document, accepts the limits', () => {
    const { accepted, rejected } = precheck(
      [file('big.png', 21 * MB), file('big.pdf', 51 * MB), file('ok.png', 20 * MB), file('ok.pdf', 50 * MB)],
      0
    )
    expect(accepted.map((f) => f.name)).toEqual(['ok.png', 'ok.pdf'])
    expect(rejected).toEqual([
      { name: 'big.png', reason: '21 МБ, а можно до 20 МБ. Сожмите файл или разделите на части' },
      { name: 'big.pdf', reason: '51 МБ, а можно до 50 МБ. Сожмите файл или разделите на части' }
    ])
  })

  it('rejects the 11th file', () => {
    const files = Array.from({ length: 3 }, (_, i) => file(`f${String(i)}.pdf`))
    const { accepted, rejected } = precheck(files, 8)
    expect(accepted.map((f) => f.name)).toEqual(['f0.pdf', 'f1.pdf'])
    expect(rejected).toEqual([{ name: 'f2.pdf', reason: 'Прикреплено 10 файлов из 10. Уберите файл, чтобы добавить другой' }])
  })
})

describe('formatFileSize', () => {
  it('formats sizes', () => {
    expect(formatFileSize(184 * 1024)).toBe('184 КБ')
    expect(formatFileSize(Math.round(2.1 * MB))).toBe('2,1 МБ')
    expect(formatFileSize(64 * MB)).toBe('64 МБ')
    expect(formatFileSize(500)).toBe('500 Б')
  })
})
