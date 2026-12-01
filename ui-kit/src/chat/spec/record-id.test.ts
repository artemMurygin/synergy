import { describe, expect, it } from 'vitest'
import { recordId } from './record-id'

describe('recordId', () => {
  it('takes a valid id of the field', () => {
    expect(recordId('ПРГ-0160')).toBe('ПРГ-0160')
    expect(recordId('КРС-12345')).toBe('КРС-12345')
  })

  it('trims the id', () => {
    expect(recordId(' ПРГ-0160 ')).toBe('ПРГ-0160')
  })

  it('takes the id from the subtitle when the field is missing', () => {
    expect(recordId(undefined, 'ПРГ-0160, бакалавриат, Менеджмент 38.03.02')).toBe('ПРГ-0160')
    expect(recordId(undefined, 'КРС-0143, профессиональная переподготовка')).toBe('КРС-0143')
  })

  it('prefers the field over the subtitle', () => {
    expect(recordId('ПРГ-0001', 'ПРГ-0160, бакалавриат')).toBe('ПРГ-0001')
  })

  it('falls back to the subtitle when the field is not an id', () => {
    expect(recordId('БАК-1', 'ПРГ-0160, бакалавриат')).toBe('ПРГ-0160')
  })

  it('rejects ids with fewer than four digits and foreign prefixes', () => {
    expect(recordId('ПРГ-016')).toBeNull()
    expect(recordId('БАК-0160')).toBeNull()
    expect(recordId(undefined, 'ПРГ-12, текст')).toBeNull()
  })

  it('does not take a part of a longer word', () => {
    expect(recordId(undefined, 'АПРГ-0160')).toBeNull()
  })

  it('returns null without id and subtitle', () => {
    expect(recordId()).toBeNull()
    expect(recordId('', '')).toBeNull()
  })
})
