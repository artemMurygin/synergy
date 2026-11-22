import { describe, expect, it } from 'vitest'
import { SPEC_RULES, buildSpecWidgetsPrompt, catalog } from './catalog'

describe('catalog', () => {
  it('accepts valid table props', () => {
    const props = {
      title: 'Выручка',
      columns: [
        { key: 'name', label: 'Менеджер' },
        { key: 'sum', label: 'Сумма', align: 'right', format: 'currency' },
      ],
      rows: [{ name: 'Иванов', sum: 1200 }, { name: 'Петров', sum: null }],
    }
    expect(catalog.validateProps('Table', props)).toEqual([])
  })

  it('rejects props without columns and with a wrong format', () => {
    expect(catalog.validateProps('Table', { rows: [] }).length).toBeGreaterThan(0)
    const wrongFormat = { columns: [{ key: 'a', label: 'A', format: 'date' }], rows: [] }
    expect(catalog.validateProps('Table', wrongFormat).length).toBeGreaterThan(0)
  })

  it('builds a prompt with the component and the rules', () => {
    const prompt = buildSpecWidgetsPrompt()
    expect(prompt).toContain('Table')
    for (const rule of SPEC_RULES) expect(prompt).toContain(rule)
  })
})
