import { describe, expect, it } from 'vitest'
import type { ProgramColumn, ProgramRow } from './program-data'
import { pickKeyFields, splitPrice } from './program-fields'

const col = (key: string, label: string, format: ProgramColumn['format'] = 'text'): ProgramColumn => ({
  key,
  label,
  align: format === 'text' ? 'left' : 'right',
  format,
})
const row = (values: ProgramRow['values'], id?: string | null): ProgramRow => ({
  title: 'Предпринимательство',
  id: id === null ? undefined : (id ?? 'ПРГ-0160'),
  values,
})

describe('splitPrice', () => {
  it('делит по последнему «₽»: сумма и период', () => {
    expect(splitPrice('180 000–460 000 ₽ в год, первый год')).toEqual({ amount: '180 000–460 000 ₽', period: 'в год, первый год' })
  })

  it('берёт именно последний «₽»', () => {
    expect(splitPrice('от 100 ₽ до 200 ₽ в год')).toEqual({ amount: 'от 100 ₽ до 200 ₽', period: 'в год' })
  })

  it('без «₽» цена остаётся целиком', () => {
    expect(splitPrice('по запросу')).toEqual({ amount: 'по запросу', period: undefined })
  })

  it('«₽» в конце: периода нет', () => {
    expect(splitPrice('240 000 ₽')).toEqual({ amount: '240 000 ₽', period: undefined })
  })
})

const columns = [
  col('price', 'Стоимость', 'rub'),
  col('formats', 'Форма полностью'),
  col('formats_short', 'Форма'),
  col('durations', 'Срок'),
  col('admission_bases', 'База поступления'),
  col('course_info', 'Вид и часы'),
  col('government_support', 'Господдержка', 'flag'),
  col('direction', 'Направление'),
  col('direction_code', 'Код направления'),
  col('org', 'Организация'),
  col('notes', 'Примечания'),
]

describe('pickKeyFields', () => {
  const values = {
    price: '180 000–460 000 ₽ в год, первый год',
    formats: 'ПКО, ПВО очная',
    formats_short: 'Очно, вечером',
    durations: '4 г',
    admission_bases: '11 кл.',
    government_support: true,
    direction: 'Менеджмент',
    direction_code: '38.03.02',
    org: 'Синергия',
    notes: 'Примечание',
  }

  it('цена делится на сумму и период', () => {
    expect(pickKeyFields(columns, row(values)).price).toEqual({ amount: '180 000–460 000 ₽', period: 'в год, первый год' })
  })

  it('число с форматом rub даёт сумму без периода', () => {
    const price = pickKeyFields(columns, row({ price: 240000 })).price
    expect(price?.amount).toMatch(/^240\s000\s₽$/)
    expect(price?.period).toBeUndefined()
  })

  it('formats_short важнее formats; полные формы уходят в остальные поля', () => {
    const picked = pickKeyFields(columns, row(values))
    expect(picked.key.map((f) => f.label)).toEqual(['Форма', 'Срок', 'База поступления'])
    expect(picked.more.map((f) => f.label)).toContain('Форма полностью')
  })

  it('без formats_short ключевым становится formats', () => {
    const picked = pickKeyFields(columns, row({ ...values, formats_short: null }))
    expect(picked.key.map((f) => f.label)).toEqual(['Форма полностью', 'Срок', 'База поступления'])
    expect(picked.more.map((f) => f.label)).not.toContain('Форма полностью')
  })

  it('course_info ключевое поле, господдержка чип', () => {
    const picked = pickKeyFields(columns, row({ course_info: '72 ч', government_support: true }))
    expect(picked.key.map((f) => f.label)).toEqual(['Вид и часы'])
    expect(picked.chips.map((f) => f.label)).toEqual(['Господдержка'])
  })

  it('строка под названием: id, направление и код', () => {
    expect(pickKeyFields(columns, row(values)).meta).toBe('ПРГ-0160, Менеджмент 38.03.02')
    expect(pickKeyFields(columns, row({ direction: 'Менеджмент' })).meta).toBe('ПРГ-0160, Менеджмент')
    expect(pickKeyFields(columns, row({ direction_code: '38.03.02' }, null)).meta).toBe('38.03.02')
    expect(pickKeyFields(columns, row({}, null)).meta).toBe('')
  })

  it('остальное (организация, примечания) идёт в «Ещё», направление и код туда не попадают', () => {
    const picked = pickKeyFields(columns, row(values))
    expect(picked.more.map((f) => f.label)).toEqual(['Форма полностью', 'Организация', 'Примечания'])
  })

  it('пустые значения пропускаются', () => {
    const picked = pickKeyFields(columns, row({ durations: '—', admission_bases: '', org: null }))
    expect(picked.key).toEqual([])
    expect(picked.more).toEqual([])
  })

  it('нет ключевых колонок: первые три непустые — ключевые, остальные в «Ещё»', () => {
    const plain = [col('a', 'А'), col('b', 'Б'), col('c', 'В'), col('d', 'Г')]
    const picked = pickKeyFields(plain, row({ a: '1', b: '', c: '3', d: '4' }))
    expect(picked.price).toBeUndefined()
    expect(picked.key.map((f) => f.label)).toEqual(['А', 'В', 'Г'])
    expect(picked.more).toEqual([])
    const wide = pickKeyFields(plain.concat(col('e', 'Д')), row({ a: '1', b: '2', c: '3', d: '4', e: '5' }))
    expect(wide.key.map((f) => f.label)).toEqual(['А', 'Б', 'В'])
    expect(wide.more.map((f) => f.label)).toEqual(['Г', 'Д'])
  })

  it('цена, направление и господдержка не считаются ключевыми колонками: первые три остальных поля на виду', () => {
    const cols = [col('price', 'Цена', 'rub'), col('direction', 'Направление'), col('government_support', 'Господдержка', 'flag'), col('a', 'А'), col('b', 'Б'), col('c', 'В'), col('d', 'Д')]
    const picked = pickKeyFields(cols, row({ price: 1000, direction: 'Х', government_support: true, a: '1', b: '2', c: '3', d: '4' }))
    expect(picked.key.map((f) => f.label)).toEqual(['А', 'Б', 'В'])
    expect(picked.more.map((f) => f.label)).toEqual(['Д'])
    expect(picked.price?.amount).toMatch(/1\s000/)
  })
})
