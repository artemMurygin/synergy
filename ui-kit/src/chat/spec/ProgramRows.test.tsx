import type { ChatModelAdapter } from '@assistant-ui/react'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { ChatSearchQueryContext } from '../chat-search-context'
import { RuntimeHarness } from '../test-helpers'
import { ThreadActionsContext, type ThreadActions } from '../thread-context'
import { DEFAULT_VISIBLE_ROWS, type ProgramColumn, type ProgramRow } from './program-data'
import { ProgramRows } from './ProgramRows'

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

const col = (key: string, label: string, format: ProgramColumn['format'] = 'text'): ProgramColumn => ({
  key,
  label,
  align: format === 'text' ? 'left' : 'right',
  format,
})
const columns: ProgramColumn[] = [
  col('price', 'Стоимость', 'rub'),
  col('formats_short', 'Форма'),
  col('formats', 'Форма полностью'),
  col('durations', 'Срок'),
  col('admission_bases', 'База поступления'),
  col('government_support', 'Господдержка', 'flag'),
  col('direction', 'Направление'),
  col('direction_code', 'Код направления'),
  col('org', 'Организация'),
]

function makeRows(count: number): ProgramRow[] {
  return Array.from({ length: count }, (_, i) => ({
    title: `Программа ${String(i + 1)}`,
    id: `КРС-${String(i + 1)}`,
    values: {
      price: i === 0 ? '180 000–460 000 ₽ в год, первый год' : 1000 * (i + 1),
      formats_short: 'Очно, вечером',
      formats: 'ПКО, ПВО очная',
      durations: i === 1 ? null : '4 г',
      admission_bases: '11 кл.',
      government_support: i === 2,
      direction: 'Менеджмент',
      direction_code: '38.03.02',
      org: 'Синергия',
    },
  }))
}

function setup(
  props: Partial<Parameters<typeof ProgramRows>[0]> = {},
  options: { actions?: Partial<ThreadActions>; query?: string } = {},
) {
  received.length = 0
  return render(
    <RuntimeHarness adapter={adapter}>
      <ThreadActionsContext.Provider value={{ ...base, ...options.actions }}>
        <ChatSearchQueryContext.Provider value={options.query ?? ''}>
          <ProgramRows title="Бакалавриат" columns={columns} rows={makeRows(5)} visibleRows={10} {...props} />
        </ChatSearchQueryContext.Provider>
      </ThreadActionsContext.Provider>
    </RuntimeHarness>,
  )
}

describe('ProgramRows: строка', () => {
  it('список с именем, по элементу на программу', () => {
    setup()
    expect(screen.getByRole('list', { name: 'Бакалавриат' })).toBeTruthy()
    expect(screen.getAllByRole('listitem')).toHaveLength(5)
  })

  it('название, строка под ним (id, направление, код), цена с периодом', () => {
    setup({ rows: makeRows(1) })
    const item = screen.getByRole('listitem')
    expect(within(item).getByText('Программа 1')).toBeTruthy()
    expect(within(item).getByText('КРС-1, Менеджмент 38.03.02')).toBeTruthy()
    expect(within(item).getByText('180 000–460 000 ₽')).toBeTruthy()
    expect(within(item).getByText('в год, первый год')).toBeTruthy()
  })

  it('ключевые поля: короткая форма, срок, база; полная форма и направление не среди них', () => {
    setup({ rows: makeRows(1) })
    const item = screen.getByRole('listitem')
    expect(within(item).getByText('Очно, вечером')).toBeTruthy()
    expect(within(item).getByText('Срок')).toBeTruthy()
    expect(within(item).getByText('База поступления')).toBeTruthy()
    expect(within(item).queryByText('ПКО, ПВО очная')).toBeNull()
    expect(within(item).queryByText('Организация')).toBeNull()
  })

  it('срок и база занимают колонки постоянной ширины, форма - остаток', () => {
    setup({ rows: makeRows(1) })
    const width = (label: string) => screen.getByText(label).closest('dl > div')?.className ?? ''
    expect(width('Форма')).toContain('flex-1')
    expect(width('Срок')).toContain('w-[170px]')
    expect(width('База поступления')).toContain('w-[150px]')
  })

  it('пустое ключевое поле не показывается, прочерка нет', () => {
    setup({ rows: makeRows(2) })
    const second = at(screen.getAllByRole('listitem'), 1)
    expect(within(second).queryByText('Срок')).toBeNull()
    expect(second.textContent).not.toContain('—')
  })

  it('господдержка: чип с подписью колонки, без «Да»', () => {
    setup({ rows: makeRows(3) })
    const third = at(screen.getAllByRole('listitem'), 2)
    expect(within(third).getByText('Господдержка')).toBeTruthy()
    expect(within(third).queryByText('Да')).toBeNull()
    expect(within(at(screen.getAllByRole('listitem'), 0)).queryByText('Господдержка')).toBeNull()
  })

  it('«Ещё N полей» раскрывает остальное, «Свернуть» возвращает', async () => {
    setup({ rows: makeRows(1) })
    const toggle = screen.getByRole('button', { name: 'Ещё 2 поля' })
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    await userEvent.click(toggle)
    const item = screen.getByRole('listitem')
    expect(within(item).getByText('Организация')).toBeTruthy()
    expect(within(item).getByText('ПКО, ПВО очная')).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Свернуть' }))
    expect(within(item).queryByText('Организация')).toBeNull()
  })

  it('строки раскрываются независимо', async () => {
    setup({ rows: makeRows(2) })
    await userEvent.click(at(screen.getAllByRole('button', { name: /Ещё \d/ }), 0))
    expect(screen.getAllByText('Организация')).toHaveLength(1)
  })

  it('без колонок с ключевыми именами: первые три поля на виду, остальное в «Ещё»', async () => {
    const plain = ['а', 'б', 'в', 'г'].map((k) => col(k, `П ${k}`))
    setup({ columns: plain, rows: [{ title: 'П', id: undefined, values: { а: '1', б: '2', в: '3', г: '4' } }] })
    expect(screen.getByText('П в')).toBeTruthy()
    expect(screen.queryByText('П г')).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Ещё 1 поле' }))
    expect(screen.getByText('П г')).toBeTruthy()
  })

  it('старый ответ без formats_short: на виду полная форма', () => {
    const old = columns.filter((c) => c.key !== 'formats_short')
    setup({ columns: old, rows: makeRows(1) })
    expect(screen.getByText('Форма полностью')).toBeTruthy()
    expect(screen.getByText('ПКО, ПВО очная')).toBeTruthy()
  })
})

describe('ProgramRows: спойлер', () => {
  it('по умолчанию видно DEFAULT_VISIBLE_ROWS строк, скрытые не в DOM, спойлер с числом скрытых', () => {
    setup({ rows: makeRows(10), visibleRows: undefined })
    expect(screen.getAllByRole('listitem')).toHaveLength(DEFAULT_VISIBLE_ROWS)
    expect(screen.queryByText('Программа 4')).toBeNull()
    expect(screen.getByRole('button', { name: `Показать ещё ${String(10 - DEFAULT_VISIBLE_ROWS)}` })).toBeTruthy()
  })

  it('учитывает visibleRows агента', () => {
    setup({ rows: makeRows(10), visibleRows: 5 })
    expect(screen.getAllByRole('listitem')).toHaveLength(5)
    expect(screen.getByRole('button', { name: 'Показать ещё 5' })).toBeTruthy()
  })

  it('спойлер раскрывает все скрытые строки сразу и исчезает', async () => {
    setup({ rows: makeRows(10), visibleRows: 2 })
    await userEvent.click(screen.getByRole('button', { name: 'Показать ещё 8' }))
    expect(screen.getAllByRole('listitem')).toHaveLength(10)
    expect(screen.getByText('Программа 10')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Показать ещё/ })).toBeNull()
  })

  it('без спойлера, если строк не больше видимых', () => {
    setup({ rows: makeRows(3), visibleRows: 3 })
    expect(screen.queryByRole('button', { name: /Показать ещё/ })).toBeNull()
    expect(screen.getAllByRole('listitem')).toHaveLength(3)
  })
})

describe('ProgramRows: «Подробнее» и доступность', () => {
  it('кнопка в каждой строке с названием программы в имени; нажатие шлёт сообщение', async () => {
    setup({ rows: makeRows(2) })
    const buttons = screen.getAllByRole('button', { name: /Подробнее о курсе/ })
    expect(buttons).toHaveLength(2)
    await userEvent.click(at(buttons, 0))
    await waitFor(() => {
      expect(received).toEqual(['Расскажи подробнее о курсе «Программа 1» (КРС-1)'])
    })
  })

  it('кнопки неактивны, пока агент отвечает; спойлер и «Ещё» остаются активными', () => {
    setup({ rows: makeRows(6), visibleRows: 2 }, { actions: { serverRunning: true } })
    for (const button of screen.getAllByRole('button', { name: /Подробнее о курсе/ })) {
      expect(button).toHaveProperty('disabled', true)
    }
    expect(screen.getByRole('button', { name: 'Показать ещё 4' })).toHaveProperty('disabled', false)
    expect(screen.getAllByRole('button', { name: /Ещё \d/ })[0]).toHaveProperty('disabled', false)
  })

  it('кнопки неактивны без связи', () => {
    setup({ rows: makeRows(2) }, { actions: { offline: true } })
    for (const button of screen.getAllByRole('button', { name: /Подробнее о курсе/ })) {
      expect(button).toHaveProperty('disabled', true)
    }
  })

  it('Tab идёт по «Ещё», «Подробнее» строк и спойлеру', async () => {
    setup({ rows: makeRows(4), visibleRows: 2 })
    await userEvent.tab()
    expect(document.activeElement?.textContent).toContain('Ещё 2 поля')
    await userEvent.tab()
    expect(document.activeElement?.getAttribute('aria-label')).toContain('Программа 1')
    await userEvent.tab()
    await userEvent.tab()
    expect(document.activeElement?.getAttribute('aria-label')).toContain('Программа 2')
    await userEvent.tab()
    expect(document.activeElement?.textContent).toContain('Показать ещё 2')
  })

  it('нет названия: имя списка из ariaLabel, иначе «Список программ»', () => {
    setup({ title: undefined, ariaLabel: 'Магистратура' })
    expect(screen.getByRole('list', { name: 'Магистратура' })).toBeTruthy()
  })
})

describe('ProgramRows: пустой список и поиск', () => {
  it('нет строк: «Нет данных», без списка', () => {
    setup({ rows: [] })
    expect(screen.getByText(/Нет данных/)).toBeTruthy()
    expect(screen.queryByRole('list')).toBeNull()
  })

  it('подсвечивает совпадение в названии и значениях', () => {
    const { container } = setup({ rows: makeRows(2) }, { query: 'вечером' })
    expect(container.querySelectorAll('mark[data-chat-match]')).toHaveLength(2)
    const named = setup({ rows: makeRows(2) }, { query: 'Программа 2' })
    expect(Array.from(named.container.querySelectorAll('mark[data-chat-match]')).some((m) => m.textContent === 'Программа 2')).toBe(true)
  })
})
