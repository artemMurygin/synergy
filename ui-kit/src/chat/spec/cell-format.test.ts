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
    const result = plain(formatCell(1200000, 'rub'))
    expect(result).toContain('1 200 000')
    expect(result).toMatch(/₽$/)
  })

  it('formats percent with a non-breaking space', () => {
    expect(formatCell(12.5, 'percent')).toBe('12,5\u00a0%')
  })

  it('shows a dash for empty values', () => {
    expect(formatCell(null, 'number')).toBe('—')
    expect(formatCell(undefined, 'rub')).toBe('—')
  })
})
