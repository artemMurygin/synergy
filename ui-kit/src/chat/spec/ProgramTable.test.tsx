import type { ChatModelAdapter } from '@assistant-ui/react'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { ChatSearchQueryContext } from '../chat-search-context'
import { RuntimeHarness } from '../test-helpers'
import { ThreadActionsContext, type ThreadActions } from '../thread-context'
import { DEFAULT_VISIBLE_ROWS, type ProgramColumn, type ProgramRow } from './program-data'
import { ProgramTable } from './ProgramTable'

function at<T>(items: T[], index: number): T {
  const item = items[index]
  if (item === undefined) throw new Error('missing item')
  return item
}

const received: string[] = []
const adapter: ChatModelAdapter = {
  // eslint-disable-next-line require-yield
  async *run({ messages }) {
    const part = messages.at(-1)?.content.at(0)
    received.push(part?.type === 'text' ? part.text : '')
    await new Promise<void>(() => undefined)
  },
}
const base: ThreadActions = { serverRunning: false, onRetry: () => undefined, onCancel: () => undefined }

const columns: ProgramColumn[] = [
  { key: 'form', label: 'Форма', align: 'left', format: 'text' },
  { key: 'term', label: 'Срок', align: 'left', format: 'text' },
  { key: 'price', label: 'Стоимость', align: 'right', format: 'rub' },
]

function makeRows(count: number): ProgramRow[] {
  return Array.from({ length: count }, (_, i) => ({
    title: `Программа ${String(i + 1)}`,
    id: `КРС-${String(i + 1)}`,
    values: { form: 'Очно', term: i === 1 ? null : '4 г.', price: 1000 * (i + 1) },
  }))
}

function setup(
  props: Partial<Parameters<typeof ProgramTable>[0]> = {},
  options: { actions?: Partial<ThreadActions>; query?: string } = {},
) {
  received.length = 0
  return render(
    <RuntimeHarness adapter={adapter}>
      <ThreadActionsContext.Provider value={{ ...base, ...options.actions }}>
        <ChatSearchQueryContext.Provider value={options.query ?? ''}>
          <ProgramTable title="Бакалавриат" columns={columns} rows={makeRows(5)} visibleRows={10} {...props} />
        </ChatSearchQueryContext.Provider>
      </ThreadActionsContext.Provider>
    </RuntimeHarness>,
  )
}

describe('ProgramTable: раскладка', () => {
  it('размечена как таблица с заголовками колонок в порядке агента', () => {
    setup()
    const table = screen.getByRole('table', { name: 'Бакалавриат' })
    const heads = within(table).getAllByRole('columnheader')
    expect(heads.slice(0, 4).map((h) => h.textContent)).toEqual(['Программа', 'Форма', 'Срок', 'Стоимость'])
    expect(heads[0]?.getAttribute('scope')).toBe('col')
  })

  it('рисует строку на каждую программу: название и id в первой колонке, значения по формату, прочерк', () => {
    setup()
    const rows = within(screen.getByRole('table')).getAllByRole('row').slice(1)
    expect(rows).toHaveLength(5)
    const first = within(at(rows, 0)).getAllByRole('cell')
    expect(first[0]?.textContent).toContain('Программа 1')
    expect(first[0]?.textContent).toContain('КРС-1')
    expect(first[3]?.textContent).toMatch(/^1\s000\s₽$/)
    expect(within(at(rows, 1)).getAllByRole('cell')[2]?.textContent).toBe('—')
  })

  it('широкая таблица лежит в именованной области, до которой доходит клавиатура', () => {
    setup()
    const scroll = screen.getByRole('region')
    expect(scroll.getAttribute('aria-label')).not.toBe('')
    expect(scroll.tabIndex).toBe(0)
    expect(scroll.contains(screen.getByRole('table'))).toBe(true)
  })

  it('пустой список: «Нет данных», без таблицы', () => {
    setup({ rows: [] })
    expect(screen.getByText('Нет данных')).toBeTruthy()
    expect(screen.queryByRole('table')).toBeNull()
  })
})

describe('ProgramTable: спойлер', () => {
  it('по умолчанию видно DEFAULT_VISIBLE_ROWS строк, скрытые не в DOM, спойлер с числом скрытых', () => {
    setup({ rows: makeRows(10), visibleRows: undefined })
    expect(screen.getAllByRole('row')).toHaveLength(DEFAULT_VISIBLE_ROWS + 1)
    expect(screen.queryByText('Программа 4')).toBeNull()
    expect(screen.getByRole('button', { name: `Показать ещё ${String(10 - DEFAULT_VISIBLE_ROWS)}` })).toBeTruthy()
  })

  it('учитывает visibleRows агента', () => {
    setup({ rows: makeRows(10), visibleRows: 5 })
    expect(screen.getAllByRole('row')).toHaveLength(6)
    expect(screen.getByRole('button', { name: 'Показать ещё 5' })).toBeTruthy()
  })

  it('спойлер раскрывает все скрытые строки сразу и исчезает', async () => {
    setup({ rows: makeRows(10), visibleRows: 2 })
    await userEvent.click(screen.getByRole('button', { name: 'Показать ещё 8' }))
    expect(screen.getAllByRole('row')).toHaveLength(11)
    expect(screen.getByText('Программа 10')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Показать ещё/ })).toBeNull()
  })

  it('без спойлера, если строк не больше видимых', () => {
    setup({ rows: makeRows(3), visibleRows: 3 })
    expect(screen.queryByRole('button', { name: /Показать ещё/ })).toBeNull()
    expect(screen.getAllByRole('row')).toHaveLength(4)
  })
})

describe('ProgramTable: «Подробнее» и доступность', () => {
  it('кнопка в каждой строке с названием программы в имени; нажатие шлёт сообщение', async () => {
    setup({ rows: makeRows(2) })
    const buttons = screen.getAllByRole('button', { name: /Подробнее о программе/ })
    expect(buttons).toHaveLength(2)
    await userEvent.click(at(buttons, 0))
    await waitFor(() => {
      expect(received).toEqual(['Расскажи подробнее о программе «Программа 1» (КРС-1)'])
    })
  })

  it('кнопки неактивны, пока агент отвечает; спойлер остаётся активным', () => {
    setup({ rows: makeRows(6), visibleRows: 2 }, { actions: { serverRunning: true } })
    for (const button of screen.getAllByRole('button', { name: /Подробнее о программе/ })) {
      expect(button).toHaveProperty('disabled', true)
    }
    expect(screen.getByRole('button', { name: 'Показать ещё 4' })).toHaveProperty('disabled', false)
  })

  it('кнопки неактивны без связи', () => {
    setup({ rows: makeRows(2) }, { actions: { offline: true } })
    for (const button of screen.getAllByRole('button', { name: /Подробнее о программе/ })) {
      expect(button).toHaveProperty('disabled', true)
    }
  })

  it('Tab идёт по кнопкам строк и спойлеру', async () => {
    setup({ rows: makeRows(4), visibleRows: 2 })
    await userEvent.tab()
    expect(document.activeElement).toBe(screen.getByRole('region'))
    await userEvent.tab()
    expect(document.activeElement?.getAttribute('aria-label')).toContain('Программа 1')
    await userEvent.tab()
    expect(document.activeElement?.getAttribute('aria-label')).toContain('Программа 2')
    await userEvent.tab()
    expect(document.activeElement?.textContent).toContain('Показать ещё 2')
  })
})

describe('ProgramTable: поиск по чату', () => {
  it('подсвечивает совпадения в ячейках', () => {
    const { container } = setup({ rows: makeRows(2) }, { query: 'очно' })
    expect(container.querySelectorAll('mark[data-chat-match]')).toHaveLength(2)
  })

  it('подсвечивает совпадение в названии программы и заголовке', () => {
    const { container } = setup({ rows: makeRows(2) }, { query: 'Программа 2' })
    const marks = Array.from(container.querySelectorAll('mark[data-chat-match]'))
    expect(marks.some((m) => m.textContent === 'Программа 2')).toBe(true)
  })

  it('подсвечивает совпадение в заголовке колонки и названии таблицы', () => {
    const { container } = setup({ rows: makeRows(1) }, { query: 'бакалавр' })
    expect(container.querySelectorAll('mark[data-chat-match]')).toHaveLength(1)
    const second = setup({ rows: makeRows(1) }, { query: 'стоимость' })
    expect(second.container.querySelectorAll('mark[data-chat-match]')).toHaveLength(1)
  })
})
