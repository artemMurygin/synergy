import { describe, expect, it } from 'vitest'
import { SPEC_EXAMPLE, SPEC_RULES, buildSpecWidgetsPrompt, catalog, trimGenericPrompt } from './catalog'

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
    const line = SPEC_EXAMPLE.split('\n').find((l) => l.includes('"type":"ProgramList"'))
    expect(line).toBeDefined()
    const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null
    const op: unknown = JSON.parse(line ?? '{}')
    const value = isObj(op) ? op.value : undefined
    const props = isObj(value) && isObj(value.props) ? value.props : {}
    const columns: unknown[] = Array.isArray(props.columns) ? props.columns : []
    const rows: unknown[] = Array.isArray(props.rows) ? props.rows : []
    expect(columns.length).toBeGreaterThan(0)
    expect(rows.length).toBeGreaterThan(0)
    for (const row of rows) {
      for (const column of columns) {
        if (isObj(row) && isObj(column) && isObj(row.values)) {
          expect(row.values[String(column.key)]).not.toBe(row.title)
        }
      }
    }
  })

  it('the instruction states the limits the schema no longer enforces', () => {
    const prompt = buildSpecWidgetsPrompt()
    for (const rule of ['text, number, rub, percent', 'needs a title', 'from 1 to 20', 'key and a label']) {
      expect(prompt).toContain(rule)
    }
  })
})

describe('catalog extra fields', () => {
  it('accepts group, boolean cells and the flag format', () => {
    const data = {
      columns: [{ key: 'gov', label: 'Господдержка', format: 'flag' }],
      rows: [{ title: 'A', group: 'Бакалавриат', values: { gov: true } }, { title: 'B', values: { gov: false } }],
    }
    expect(catalog.validateProps('ProgramList', data)).toEqual([])
  })

  it('rejects a wrong type of group or cell', () => {
    const columns = [{ key: 'a', label: 'A' }]
    expect(catalog.validateProps('ProgramList', { columns, rows: [{ title: 'A', group: 5 }] }).length).toBeGreaterThan(0)
    expect(catalog.validateProps('ProgramList', { columns, rows: [{ title: 'A', values: { a: {} } }] }).length).toBeGreaterThan(0)
  })

  it('accepts a card with a flag field and section text, rejects a non-string text', () => {
    const card = {
      title: 'T',
      fields: [{ label: 'Господдержка', value: true, format: 'flag' }],
      sections: [{ title: 'Цели', text: 'Текст' }, { title: 'Условия', fields: [] }],
    }
    expect(catalog.validateProps('ProgramCard', card)).toEqual([])
    expect(catalog.validateProps('ProgramCard', { ...card, sections: [{ title: 'Цели', text: 5 }] }).length).toBeGreaterThan(0)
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

describe('buildSpecWidgetsPrompt: только каталог', () => {
  it('нет разделов про state, вычисления и repeat', () => {
    const prompt = buildSpecWidgetsPrompt()
    expect(prompt).not.toContain('## Actions')
    expect(prompt).not.toContain('## Expressions')
    expect(prompt).not.toContain('## Visibility and repetition')
    expect(prompt).not.toContain('$state')
    expect(prompt).not.toContain('$calc')
    expect(prompt).not.toContain('$repeat')
    expect(prompt).not.toContain('$item')
  })
})

describe('buildSpecWidgetsPrompt: сокращение протокола', () => {
  it('нет упоминаний state, repeat, on, watch, visible; Components, Rules, Example на месте', () => {
    const prompt = buildSpecWidgetsPrompt()
    expect(prompt).not.toContain('$calc')
    expect(prompt).not.toMatch(/"state"|"repeat"|"visible"|"watch"|"on"\?|`\/state/)
    expect(prompt).not.toMatch(/repeat\?|\$repeat|\bwatch\b|\bvisible\?/)
    expect(prompt).toContain('## Components')
    expect(prompt).toContain('## Rules')
    expect(prompt).toContain('## Example')
  })

  it('trimGenericPrompt бросает ошибку, если заголовка нет', () => {
    expect(() => trimGenericPrompt('## Components\nx\n')).toThrow(/## Actions/)
    expect(() => trimGenericPrompt('## Actions\na\n\n## Expressions\nb\n')).toThrow(/Visibility/)
  })

  it('trimGenericPrompt вырезает раздел целиком и оставляет соседние', () => {
    const text = '## A\n1\n\n## Actions\na\n\n## Expressions\nb\n\n## Visibility and repetition\nc\n\n## Rules\nr\n'
    const out = trimGenericPrompt(text)
    expect(out).toBe('## A\n1\n\n## Rules\nr\n')
  })
})

describe('SPEC_RULES: поля программ', () => {
  const all = SPEC_RULES.join('\n')
  it('содержит правила про обязательный ProgramList, group, пустые, flag и ProgramCard', () => {
    expect(all).toMatch(/two or more programs or courses.*ProgramList block is required/s)
    expect(all).toContain('group')
    expect(all).toContain('«Курсы»')
    expect(all).not.toContain('Courses')
    expect(all).toMatch(/never write empty/i)
    expect(all).toContain('flag')
    expect(all).toContain('Данных карточки')
    expect(all).toMatch(/course.*ProgramCard/s)
  })
  it('правило про адреса: полностью, без изменений, без markdown', () => {
    expect(all).toMatch(/addresses.*in full.*unchanged/s)
    expect(all).toMatch(/no markdown/i)
    expect(all).toContain('ProgramCard')
  })
  it('правило группы «Подходящие курсы»: последней, одна программа с курсами всё равно список', () => {
    expect(all).toContain('«Подходящие курсы»')
    expect(all).toMatch(/«Подходящие курсы».*last/s)
    expect(all).toMatch(/«Подходящие курсы».*one program.*ProgramList/s)
  })
  it('ProgramCard принимает id записи', () => {
    expect(catalog.validateProps('ProgramCard', { title: 'A', id: 'ПРГ-0160', fields: [] })).toEqual([])
    expect(catalog.validateProps('ProgramCard', { title: 'A', id: 5, fields: [] }).length).toBeGreaterThan(0)
    expect(all).toMatch(/ProgramCard.*id/s)
  })
  it('нет правила про основные поля (organization, form, duration, start)', () => {
    expect(all).not.toContain('organization, form, duration, start')
  })
  it('пример содержит group у строк', () => {
    const line = SPEC_EXAMPLE.split('\n').find((l) => l.includes('"type":"ProgramList"')) ?? ''
    expect(line.match(/"group":/g)?.length).toBe(2)
  })
})
