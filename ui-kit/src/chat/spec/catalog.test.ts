import { describe, expect, it } from 'vitest'
import { SPEC_RULES, buildSpecWidgetsPrompt, catalog } from './catalog'

const list = {
  title: 'Программы',
  columns: [
    { key: 'name', label: 'Программа' },
    { key: 'price', label: 'Цена', align: 'right', format: 'rub' },
  ],
  rows: [
    { title: 'Маркетинг', id: 'P-1', values: { name: 'Маркетинг', price: 1200 } },
    { title: 'Право', values: { name: 'Право', price: null } },
  ],
  visibleRows: 5,
}

describe('catalog ProgramList', () => {
  it('accepts valid data', () => {
    expect(catalog.validateProps('ProgramList', list)).toEqual([])
  })

  it('accepts data without optional fields', () => {
    const minimal = { columns: [{ key: 'a', label: 'A' }], rows: [] }
    expect(catalog.validateProps('ProgramList', minimal)).toEqual([])
  })

  it('rejects data without columns', () => {
    expect(catalog.validateProps('ProgramList', { rows: [] }).length).toBeGreaterThan(0)
    expect(catalog.validateProps('ProgramList', { columns: [], rows: [] }).length).toBeGreaterThan(0)
  })

  it('does not reject visibleRows out of range or a wrong format: the renderer normalizes them', () => {
    for (const visibleRows of [0, 21, 2.5, 30]) {
      expect(catalog.validateProps('ProgramList', { ...list, visibleRows })).toEqual([])
    }
    const badFormat = { ...list, columns: [{ key: 'a', label: 'A', format: 'currency' }] }
    expect(catalog.validateProps('ProgramList', badFormat)).toEqual([])
    const noTitle = { ...list, rows: [{ values: {} }, ...list.rows] }
    expect(catalog.validateProps('ProgramList', noTitle)).toEqual([])
  })

  it('the example does not repeat the row title as a column', () => {
    expect(buildSpecWidgetsPrompt()).not.toContain('"key":"name"')
  })
})

describe('catalog ProgramCard', () => {
  it('accepts a valid card', () => {
    const card = {
      title: 'Маркетинг',
      subtitle: 'P-1',
      fields: [{ label: 'Цена', value: 1200, format: 'rub' }],
      sections: [{ title: 'Условия', fields: [{ label: 'Срок', value: '2 года' }] }],
    }
    expect(catalog.validateProps('ProgramCard', card)).toEqual([])
  })

  it('rejects a card without title or fields', () => {
    expect(catalog.validateProps('ProgramCard', { fields: [] }).length).toBeGreaterThan(0)
    expect(catalog.validateProps('ProgramCard', { title: 'A' }).length).toBeGreaterThan(0)
  })
})

describe('catalog types', () => {
  it('rejects an unknown block type', () => {
    expect(catalog.component('Table')).toBeUndefined()
    expect(catalog.component('ProgramList')).toBeDefined()
    expect(Object.keys(catalog.components).sort()).toEqual(['ProgramCard', 'ProgramList'])
  })
})

describe('buildSpecWidgetsPrompt', () => {
  it('contains both types and the rules', () => {
    const prompt = buildSpecWidgetsPrompt()
    expect(prompt).toContain('ProgramList')
    expect(prompt).toContain('ProgramCard')
    for (const rule of SPEC_RULES) expect(prompt).toContain(rule)
  })

  it('does not mention foreign types', () => {
    const prompt = buildSpecWidgetsPrompt()
    for (const word of ['Table', 'Stack', 'Heading']) {
      expect(prompt).not.toContain(word)
    }
  })
})
