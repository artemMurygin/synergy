import { describe, expect, it } from 'vitest'
import {
  DEFAULT_VISIBLE_ROWS,
  filledFields,
  groupRows,
  isEmptyCell,
  toProgramCardData,
  toProgramListData,
  visibleColumns,
  type ProgramColumn,
  type ProgramRow,
} from './program-data'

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

describe('isEmptyCell', () => {
  it('treats blanks, dashes, null and false as empty', () => {
    for (const v of [undefined, null, '', '   ', '—', '–', '-', ' - ', false]) expect(isEmptyCell(v)).toBe(true)
  })
  it('keeps real values', () => {
    for (const v of [0, 5, true, 'текст', '--', 'да']) expect(isEmptyCell(v)).toBe(false)
  })
})

describe('flag cells', () => {
  it('maps да/нет to booleans under a flag format', () => {
    const data = toProgramListData({
      columns: [{ key: 'gov', label: 'Господдержка', format: 'flag' }, { key: 'x', label: 'X' }],
      rows: [
        { title: 'A', values: { gov: 'Да', x: 'да' } },
        { title: 'B', values: { gov: ' нет ', x: 'нет' } },
        { title: 'C', values: { gov: true } },
      ],
    })
    expect(data?.columns[0]?.format).toBe('flag')
    expect(data?.rows.map((r) => r.values.gov)).toEqual([true, false, true])
    expect(data?.rows[0]?.values.x).toBe('да')
  })

  it('maps да/нет in card fields with the flag format', () => {
    const data = toProgramCardData({ title: 'T', fields: [{ label: 'Господдержка', value: 'да', format: 'flag' }] })
    expect(data?.fields).toEqual([{ label: 'Господдержка', value: true, format: 'flag' }])
  })
})

const col = (key: string, label = key): ProgramColumn => ({ key, label, align: 'left', format: 'text' })
const row = (title: string, values: ProgramRow['values'], group?: string): ProgramRow => ({ title, id: undefined, values, group })

describe('group in toProgramListData', () => {
  it('takes a non-empty string group', () => {
    const data = toProgramListData({
      columns: [{ key: 'a', label: 'A' }],
      rows: [{ title: 'x', group: 'Бакалавриат' }, { title: 'y', group: '' }, { title: 'z', group: 5 }, { title: 'w' }],
    })
    expect(data?.rows.map((r) => r.group)).toEqual(['Бакалавриат', undefined, undefined, undefined])
  })
})

describe('groupRows', () => {
  it('groups in order of first appearance, keeps row order, ungrouped go last', () => {
    const rows = [
      row('1', {}, 'Бакалавриат'),
      row('2', {}),
      row('3', {}, 'Магистратура'),
      row('4', {}, 'Бакалавриат'),
      row('5', {}, 'Магистратура'),
    ]
    const groups = groupRows(rows)
    expect(groups.map((g) => g.label)).toEqual(['Бакалавриат', 'Магистратура', undefined])
    expect(groups.map((g) => g.rows.map((r) => r.title))).toEqual([['1', '4'], ['3', '5'], ['2']])
  })

  it('gives one unnamed group when no row has a group', () => {
    const groups = groupRows([row('1', {}), row('2', {})])
    expect(groups).toHaveLength(1)
    expect(groups[0]?.label).toBeUndefined()
  })

  it('returns nothing for no rows', () => {
    expect(groupRows([])).toEqual([])
  })
})

describe('visibleColumns', () => {
  it('keeps columns with at least one non-empty value', () => {
    const columns = [col('a'), col('b'), col('c'), col('d')]
    const rows = [row('1', { a: 'x', b: '—', c: false }), row('2', { a: null, b: ' ', d: 0 })]
    expect(visibleColumns(columns, rows).map((c) => c.key)).toEqual(['a', 'd'])
  })
  it('works per group', () => {
    const columns = [col('a'), col('b')]
    const [g1, g2] = groupRows([row('1', { a: 'x' }, 'Б'), row('2', { b: 'y' }, 'М')])
    expect(visibleColumns(columns, g1?.rows ?? []).map((c) => c.key)).toEqual(['a'])
    expect(visibleColumns(columns, g2?.rows ?? []).map((c) => c.key)).toEqual(['b'])
  })
})

describe('filledFields', () => {
  it('returns non-empty values in column order without a limit', () => {
    const columns = Array.from({ length: 8 }, (_, i) => col(`k${String(i)}`, `L${String(i)}`))
    const r = row('1', { k7: 'h', k0: 'a', k3: '—', k4: 'e', k1: '', k2: 'c', k5: 'f', k6: 'g' })
    expect(filledFields(columns, r).map((f) => f.label)).toEqual(['L0', 'L2', 'L4', 'L5', 'L6', 'L7'])
  })
})

describe('toProgramCardData extras', () => {
  it('drops empty-valued fields and does not stub them', () => {
    const data = toProgramCardData({
      title: 'T',
      fields: [{ label: 'a', value: '—' }, { label: 'b', value: null }, { label: 'c', value: 'v' }],
    })
    expect(data?.fields.map((f) => f.label)).toEqual(['c'])
    expect(data?.suppliedFields).toBe(1)
    const onlyEmpty = toProgramCardData({ title: 'T', fields: [{ label: 'a', value: '' }] })
    expect(onlyEmpty?.fields).toEqual([])
    expect(onlyEmpty?.suppliedFields).toBe(0)
  })

  it('supports section text and drops empty sections', () => {
    const data = toProgramCardData({
      title: 'T',
      fields: [],
      sections: [
        { title: 'Цели', text: 'Подготовка специалистов' },
        { title: 'Пусто', fields: [{ label: 'a', value: '' }] },
        { title: 'Пробелы', text: '   ' },
        { title: 'Оба', fields: [{ label: 'a', value: 'b' }], text: 't' },
      ],
    })
    expect(data?.sections.map((s) => s.title)).toEqual(['Цели', 'Оба'])
    expect(data?.sections[0]).toMatchObject({ text: 'Подготовка специалистов', fields: [] })
    expect(data?.sections[1]).toMatchObject({ text: 't', fields: [{ label: 'a', value: 'b', format: 'text' }] })
  })

  it('keeps shape-invalid fields counted so the stub stays', () => {
    const data = toProgramCardData({ title: 'T', fields: [{ label: 'a', value: { x: 1 } }, { value: 1 }] })
    expect(data?.fields).toEqual([])
    expect(data?.suppliedFields).toBe(2)
  })
})
