import { render, screen, within } from '@testing-library/react'
import { createStateStore } from 'generative-frame/spec'
import { describe, expect, it } from 'vitest'
import { ChatSearchQueryContext } from '../chat-search-context'
import { formatCell } from './cell-format'
import { TableWidget } from './TableWidget'

const TABLE_MAX_ROWS = 200

type WidgetProps = Parameters<typeof TableWidget>[0]

function widget(props: Record<string, unknown>, query = '') {
  const full: WidgetProps = {
    id: 't',
    element: { type: 'Table' },
    props,
    children: null,
    slots: {},
    emit: () => undefined,
    setProp: () => undefined,
    bindings: {},
    state: createStateStore(),
    streaming: false,
  }
  return render(
    <ChatSearchQueryContext.Provider value={query}>
      <TableWidget {...full} />
    </ChatSearchQueryContext.Provider>,
  )
}

const columns = [
  { key: 'name', label: 'Менеджер' },
  { key: 'sum', label: 'Сумма', format: 'rub' },
  { key: 'share', label: 'Доля', format: 'percent' },
]

describe('TableWidget', () => {
  it('renders a semantic table with caption, headers and rows', () => {
    widget({ title: 'Выручка', columns, rows: [{ name: 'Иванов', sum: 1000, share: 12.5 }, { name: 'Петров', sum: null }] })
    const table = screen.getByRole('table', { name: 'Выручка' })
    expect(within(table).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Менеджер', 'Сумма', 'Доля'])
    expect(within(table).getAllByRole('columnheader')[0]?.getAttribute('scope')).toBe('col')
    expect(within(table).getAllByRole('row')).toHaveLength(3)
    expect(within(table).getByText('Иванов')).toBeTruthy()
    expect(within(table).getAllByText('—')).toBeTruthy()
  })

  it('formats numbers, currency (RUB) and percent in ru-RU', () => {
    expect(formatCell(1234.5, 'number')).toBe('1\u00a0234,5')
    expect(formatCell(1000, 'rub')).toMatch(/^1\u00a0000(,00)?\u00a0₽$/)
    expect(formatCell(12.5, 'percent')).toBe('12,5\u00a0%')
    expect(formatCell('текст', 'number')).toBe('текст')
  })

  it('shows a note for empty rows', () => {
    widget({ columns, rows: [] })
    expect(screen.getByText('Нет данных')).toBeTruthy()
    expect(screen.queryByRole('table')).toBeNull()
  })

  it('limits rows and says how many are hidden', () => {
    const rows = Array.from({ length: TABLE_MAX_ROWS + 5 }, (_, i) => ({ name: `M${String(i)}` }))
    widget({ columns: [{ key: 'name', label: 'Имя' }], rows })
    expect(screen.getAllByRole('row')).toHaveLength(TABLE_MAX_ROWS + 1)
    expect(screen.getByText(/Скрыто строк: 5/)).toBeTruthy()
  })

  it('renders nothing for props without columns', () => {
    const { container } = widget({ rows: [{ a: 1 }] })
    expect(container.firstChild).toBeNull()
  })

  it('marks search matches in the title, headers and cells', () => {
    const { container } = widget(
      { title: 'Выручка', columns: [{ key: 'name', label: 'Менеджер' }], rows: [{ name: 'Иванов' }, { name: 'Петров' }] },
      'иванов',
    )
    const marks = container.querySelectorAll('mark[data-chat-match]')
    expect(marks).toHaveLength(1)
    expect(marks[0]?.textContent).toBe('Иванов')
    expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(3)

    const header = widget({ columns: [{ key: 'name', label: 'Менеджер' }], rows: [{ name: 'А' }] }, 'менедж')
    expect(header.container.querySelectorAll('th mark[data-chat-match]')).toHaveLength(1)
  })
})
