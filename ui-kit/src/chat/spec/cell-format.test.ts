import { describe, expect, it } from 'vitest'
import { formatCell } from './cell-format'

const plain = (s: string) => s.replace(/[\u00a0\u202f]/g, ' ')

describe('formatCell', () => {
  it('shows text as is for any format', () => {
    expect(formatCell('Иванов', 'text')).toBe('Иванов')
    expect(formatCell('12 лет', 'number')).toBe('12 лет')
  })

  it('formats numbers in the Russian locale', () => {
    expect(plain(formatCell(1234567.5, 'number'))).toBe('1 234 567,5')
    expect(formatCell(7, 'text')).toBe('7')
  })

  it('formats roubles', () => {
    expect(plain(formatCell(1200000, 'rub'))).toBe('1 200 000 ₽')
    expect(plain(formatCell(189000, 'rub'))).toBe('189 000 ₽')
  })

  it('shows kopecks only when the amount has them', () => {
    expect(plain(formatCell(1234.5, 'rub'))).toBe('1 234,5 ₽')
    expect(plain(formatCell(0, 'rub'))).toBe('0 ₽')
  })

  it('formats percent with a non-breaking space', () => {
    expect(formatCell(12.5, 'percent')).toBe('12,5\u00a0%')
  })

  it('shows a dash for empty values', () => {
    expect(formatCell(null, 'number')).toBe('—')
    expect(formatCell(undefined, 'rub')).toBe('—')
  })

  it('shows a dash for blank strings and lone dashes', () => {
    for (const v of ['', '   ', '-', '–', '—', ' - ']) expect(formatCell(v, 'text')).toBe('—')
  })

  it('shows a fallback label for a true flag and a dash for empty', () => {
    expect(formatCell(true, 'flag')).toBe('Да')
    expect(formatCell(false, 'flag')).toBe('—')
    expect(formatCell(null, 'flag')).toBe('—')
    expect(formatCell(undefined, 'flag')).toBe('—')
  })
})
