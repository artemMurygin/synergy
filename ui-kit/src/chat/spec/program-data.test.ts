import { describe, expect, it } from 'vitest'
import { DEFAULT_VISIBLE_ROWS, toProgramCardData, toProgramListData } from './program-data'

describe('toProgramListData', () => {
  it('uses 3 as the default of visible rows', () => {
    expect(DEFAULT_VISIBLE_ROWS).toBe(3)
  })

  it('narrows valid props', () => {
    const data = toProgramListData({
      title: 'Программы',
      columns: [{ key: 'price', label: 'Цена', format: 'rub' }, { key: 'name', label: 'Название' }],
      rows: [{ title: 'Маркетинг', id: 'P-1', values: { price: 5, name: 'М' } }],
      visibleRows: 7,
    })
    expect(data).toEqual({
      title: 'Программы',
      columns: [
        { key: 'price', label: 'Цена', align: 'right', format: 'rub' },
        { key: 'name', label: 'Название', align: 'left', format: 'text' },
      ],
      rows: [{ title: 'Маркетинг', id: 'P-1', values: { price: 5, name: 'М' } }],
      suppliedRows: 1,
      visibleRows: 7,
    })
  })

  it('applies defaults and drops invalid parts', () => {
    const data = toProgramListData({
      columns: [{ key: 'a', label: 'A' }, { label: 'no key' }, 5, { key: 'b', label: 'B', format: 'bad' }],
      rows: [{ title: 'ok', values: { a: 1, b: { x: 1 } } }, { values: {} }, 'str', { title: 'noValues', id: 3 }],
      visibleRows: 100,
    })
    expect(data?.visibleRows).toBe(DEFAULT_VISIBLE_ROWS)
    expect(data?.columns.map((c) => c.key)).toEqual(['a', 'b'])
    expect(data?.columns[1]?.format).toBe('text')
    expect(data?.title).toBeUndefined()
    expect(data?.rows).toEqual([
      { title: 'ok', id: undefined, values: { a: 1 } },
      { title: 'noValues', id: undefined, values: {} },
    ])
  })

  it('returns null without usable columns', () => {
    expect(toProgramListData(null)).toBeNull()
    expect(toProgramListData({ rows: [] })).toBeNull()
    expect(toProgramListData({ columns: [{ label: 'x' }], rows: [] })).toBeNull()
  })
})

describe('toProgramCardData', () => {
  it('narrows a card with sections', () => {
    const data = toProgramCardData({
      title: 'Маркетинг',
      subtitle: 'P-1',
      fields: [{ label: 'Цена', value: 10, format: 'rub' }, { label: 'x' }, { value: 1 }],
      sections: [{ title: 'Условия', fields: [{ label: 'Срок', value: '2 года' }] }, { fields: [] }],
    })
    expect(data).toEqual({
      title: 'Маркетинг',
      subtitle: 'P-1',
      fields: [{ label: 'Цена', value: 10, format: 'rub' }],
      sections: [{ title: 'Условия', fields: [{ label: 'Срок', value: '2 года', format: 'text' }] }],
      suppliedFields: 4,
    })
  })

  it('returns null without a title', () => {
    expect(toProgramCardData({ fields: [] })).toBeNull()
    expect(toProgramCardData('x')).toBeNull()
  })
})
