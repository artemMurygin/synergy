import type { ChatModelAdapter } from '@assistant-ui/react'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ChatSearchQueryContext } from '../chat-search-context'
import { RuntimeHarness } from '../test-helpers'
import { ThreadActionsContext, type ThreadActions } from '../thread-context'
import type { ProgramColumn, ProgramRow } from './program-data'
import { ProgramCarousel } from './ProgramCarousel'

const adapter: ChatModelAdapter = {
  async *run() {
    await Promise.resolve()
    yield { content: [{ type: 'text', text: 'ok' }] }
  },
}
const base: ThreadActions = { serverRunning: false, onRetry: () => undefined, onCancel: () => undefined }

const columns: ProgramColumn[] = [
  { key: 'form', label: 'Форма', align: 'left', format: 'text' },
  { key: 'term', label: 'Срок', align: 'left', format: 'text' },
  { key: 'price', label: 'Стоимость', align: 'right', format: 'rub' },
  { key: 'extra', label: 'Лишняя', align: 'left', format: 'text' },
]

function rows(count: number): ProgramRow[] {
  return Array.from({ length: count }, (_, i) => ({
    title: `Программа ${String(i + 1)}`,
    id: `КРС-${String(i + 1)}`,
    values: { form: 'Очная', term: '4 г.', price: 1000 * (i + 1), extra: 'скрыто' },
  }))
}

const scrollTo = vi.fn()

function setup(
  props: { title?: string; columns?: ProgramColumn[]; rows?: ProgramRow[] } = {},
  actions: Partial<ThreadActions> = {},
  query = '',
) {
  const view = render(
    <RuntimeHarness adapter={adapter}>
      <ThreadActionsContext.Provider value={{ ...base, ...actions }}>
        <ChatSearchQueryContext.Provider value={query}>
          <ProgramCarousel title={props.title} columns={props.columns ?? columns} rows={props.rows ?? rows(10)} />
        </ChatSearchQueryContext.Provider>
      </ThreadActionsContext.Provider>
    </RuntimeHarness>,
  )
  const strip = screen.getByRole('list')
  strip.scrollTo = scrollTo
  return { ...view, strip }
}

function buttonNamed(name: string | RegExp, index = 0): HTMLButtonElement {
  const button = screen.getAllByRole('button', { name })[index]
  if (!(button instanceof HTMLButtonElement)) throw new Error('expected a button')
  return button
}

function layout(strip: HTMLElement, total: number) {
  Object.defineProperty(strip, 'clientWidth', { configurable: true, value: 348 })
  Object.defineProperty(strip, 'scrollWidth', { configurable: true, value: total * 268 - 8 })
  Array.from(strip.children).forEach((card, i) => {
    Object.defineProperty(card, 'offsetLeft', { configurable: true, value: i * 268 })
  })
}

function scrollTo_(strip: HTMLElement, left: number) {
  strip.scrollLeft = left
  act(() => {
    fireEvent.scroll(strip)
  })
}

describe('ProgramCarousel', () => {
  beforeEach(() => {
    scrollTo.mockClear()
  })

  it('shows all programs regardless of the visible rows, without a spoiler', () => {
    setup()
    expect(screen.getAllByRole('listitem')).toHaveLength(10)
    expect(screen.queryByText(/Показать/)).toBeNull()
  })

  it('the mini card shows the title, the id, the price and the first three fields', () => {
    setup()
    const card = screen.getAllByRole('listitem')[0]
    if (!card) throw new Error('no card')
    expect(within(card).getByText('Программа 1')).toBeTruthy()
    expect(within(card).getByText('КРС-1')).toBeTruthy()
    expect(within(card).getByText('Форма')).toBeTruthy()
    expect(within(card).getByText('Срок')).toBeTruthy()
    expect(within(card).getByText('Лишняя')).toBeTruthy()
    expect(within(card).getByText(/1\s000/)).toBeTruthy()
    expect(within(card).queryByText('Стоимость')).toBeNull()
    expect(within(card).getByRole('button', { name: /Подробнее/ })).toBeTruthy()
  })

  it('does not show fields with an empty value', () => {
    setup({ columns: columns.slice(0, 2), rows: [{ title: 'А', id: undefined, values: { form: null, term: '4 г.' } }] })
    const card = screen.getByRole('listitem')
    expect(within(card).getByText('Срок')).toBeTruthy()
    expect(within(card).queryByText('Форма')).toBeNull()
    expect(within(card).queryByText('—')).toBeNull()
  })

  it('shows the counter and has the accessible names', () => {
    setup({ title: 'Бакалавриат' })
    expect(screen.getByRole('group', { name: 'Бакалавриат' })).toBeTruthy()
    expect(screen.getAllByText('1 из 10').length).toBeGreaterThan(0)
    expect(screen.getByRole('button', { name: 'Назад' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Вперёд' })).toBeTruthy()
  })

  it('buttons are inactive at the edges and scroll to the neighbour card', async () => {
    const { strip } = setup()
    layout(strip, 10)
    scrollTo_(strip, 0)
    const prev = buttonNamed('Назад')
    const next = buttonNamed('Вперёд')
    expect(prev.getAttribute('aria-disabled')).toBe('true')
    expect(next.getAttribute('aria-disabled')).toBe('false')
    await userEvent.click(next)
    expect(scrollTo).toHaveBeenCalledWith(expect.objectContaining({ left: 268 }))
    scrollTo_(strip, 10 * 268 - 8 - 348)
    expect(next.getAttribute('aria-disabled')).toBe('true')
    expect(prev.getAttribute('aria-disabled')).toBe('false')
  })

  it('keeps the keyboard focus on the arrow when it reaches the edge', async () => {
    const { strip } = setup()
    layout(strip, 10)
    scrollTo_(strip, 10 * 268 - 8 - 348 - 268)
    const next = buttonNamed('Вперёд')
    await userEvent.tab()
    await userEvent.tab()
    next.focus()
    expect(document.activeElement).toBe(next)
    scrollTo_(strip, 10 * 268 - 8 - 348)
    expect(next.getAttribute('aria-disabled')).toBe('true')
    expect(document.activeElement).toBe(next)
  })

  it('announces the position change to assistive technologies', () => {
    const { strip } = setup()
    layout(strip, 10)
    scrollTo_(strip, 2 * 268)
    const live = screen.getByRole('status')
    expect(live.textContent).toBe('3 из 10')
  })

  it('Tab reaches the arrows and the details buttons', async () => {
    const { strip } = setup({ columns: columns.slice(0, 3) })
    layout(strip, 10)
    scrollTo_(strip, 0)
    await userEvent.tab()
    expect(document.activeElement).toBe(screen.getAllByRole('button', { name: /Подробнее/ })[0])
    for (let i = 0; i < 9; i++) await userEvent.tab()
    expect(document.activeElement).toBe(screen.getAllByRole('button', { name: /Подробнее/ })[9])
    await userEvent.tab()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Назад' }))
    await userEvent.tab()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Вперёд' }))
  })

  it('details buttons are inactive while the agent answers, arrows stay active', () => {
    const { strip } = setup({}, { serverRunning: true })
    layout(strip, 10)
    scrollTo_(strip, 268)
    for (let i = 0; i < 10; i++) expect(buttonNamed(/Подробнее/, i).disabled).toBe(true)
    expect(buttonNamed('Назад').getAttribute('aria-disabled')).toBe('false')
    expect(buttonNamed('Вперёд').getAttribute('aria-disabled')).toBe('false')
  })

  it('keeps all the programs in one named list inside the carousel group', () => {
    const { strip } = setup()
    expect(strip.getAttribute('role')).toBe('list')
    expect(screen.getByRole('group').contains(strip)).toBe(true)
    expect(within(strip).getAllByRole('listitem')).toHaveLength(10)
  })

  it('highlights the search matches in the mini cards, including those beyond the edge', () => {
    const { container } = setup({}, {}, 'Программа 10')
    const marks = container.querySelectorAll('mark[data-chat-match]')
    expect(marks).toHaveLength(1)
    expect(marks[0]?.textContent).toBe('Программа 10')
    expect(screen.getAllByRole('listitem')[9]?.contains(marks[0] ?? null)).toBe(true)
  })
})

describe('ProgramCarousel: все непустые поля и признак', () => {
  it('показывает все непустые поля (лишние под «Ещё»), пустые не показывает, признак чипом без «Да»', async () => {
    const cols: ProgramColumn[] = [
      { key: 'spec', label: 'Специализация', align: 'left', format: 'text' },
      { key: 'a', label: 'А', align: 'left', format: 'text' },
      { key: 'b', label: 'Б', align: 'left', format: 'text' },
      { key: 'c', label: 'В', align: 'left', format: 'text' },
      { key: 'd', label: 'Г', align: 'left', format: 'text' },
      { key: 'gs', label: 'Господдержка', align: 'left', format: 'flag' },
    ]
    const r: ProgramRow[] = [{ title: 'П', id: 'П-1', values: { spec: '—', a: '1', b: '2', c: '3', d: '4', gs: true } }]
    setup({ columns: cols, rows: r })
    const card = screen.getByRole('listitem')
    for (const label of ['А', 'Б', 'В']) expect(within(card).getByText(label)).toBeTruthy()
    expect(within(card).queryByText('Г')).toBeNull()
    await userEvent.click(within(card).getByRole('button', { name: 'Ещё 2 поля' }))
    expect(within(card).getByText('Г')).toBeTruthy()
    expect(within(card).queryByText('Специализация')).toBeNull()
    expect(within(card).getAllByText('Господдержка').length).toBeGreaterThan(0)
    expect(within(card).queryByText('Да')).toBeNull()
  })
})

describe('ProgramCarousel: поля малой карточки', () => {
  const col = (key: string, label: string, format: ProgramColumn['format'] = 'text'): ProgramColumn => ({
    key,
    label,
    align: 'left',
    format,
  })

  it('шесть полей строки: все непустые в порядке колонок после раскрытия', async () => {
    const cols = ['a', 'b', 'c', 'd', 'e', 'f'].map((k) => col(k, `Поле ${k}`))
    const values = Object.fromEntries(['a', 'b', 'c', 'd', 'e', 'f'].map((k) => [k, `знач ${k}`]))
    setup({ columns: cols, rows: [{ title: 'П', id: 'П-1', values }] })
    await userEvent.click(screen.getByRole('button', { name: 'Ещё 3 поля' }))
    const labels = Array.from(screen.getByRole('listitem').querySelectorAll('dt')).map((d) => d.textContent)
    expect(labels).toEqual(['Поле a', 'Поле b', 'Поле c', 'Поле d', 'Поле e', 'Поле f'])
  })

  it('меньше трёх колонок: только имеющиеся поля, без пустых подписей', () => {
    setup({ columns: [col('a', 'Форма'), col('b', 'Срок')], rows: [{ title: 'П', id: 'П-1', values: { a: 'Очно', b: '4 г.' } }] })
    expect(screen.getByRole('listitem').querySelectorAll('dt')).toHaveLength(2)
  })

  it('пустое поле не показывается: ни подписи, ни прочерка', () => {
    setup({
      columns: [col('a', 'Форма'), col('b', 'Срок'), col('c', 'Профиль')],
      rows: [{ title: 'П', id: 'П-1', values: { a: 'Очно', b: '', c: null } }],
    })
    const card = screen.getByRole('listitem')
    expect(within(card).queryByText('Срок')).toBeNull()
    expect(within(card).queryByText('Профиль')).toBeNull()
    expect(card.textContent).not.toContain('—')
  })

  it('господдержка: чип с подписью колонки без «да»', () => {
    setup({ columns: [col('g', 'Господдержка', 'flag')], rows: [{ title: 'П', id: 'П-1', values: { g: true } }] })
    const card = screen.getByRole('listitem')
    expect(within(card).getAllByText('Господдержка').length).toBeGreaterThan(0)
    expect(within(card).queryByText(/^да$/i)).toBeNull()
  })

  it('двенадцать полей: после раскрытия показаны все, без лимита', async () => {
    const keys = Array.from({ length: 12 }, (_, i) => `k${String(i)}`)
    setup({
      columns: keys.map((k) => col(k, `П ${k}`)),
      rows: [{ title: 'П', id: 'П-1', values: Object.fromEntries(keys.map((k) => [k, `в ${k}`])) }],
    })
    expect(screen.getByRole('listitem').querySelectorAll('dt')).toHaveLength(3)
    await userEvent.click(screen.getByRole('button', { name: 'Ещё 9 полей' }))
    expect(screen.getByRole('listitem').querySelectorAll('dt')).toHaveLength(12)
  })

  it('длинное примечание: значение в ClampText на 2 строки', () => {
    const long = 'Очень длинное примечание. '.repeat(20)
    setup({ columns: [col('n', 'Примечания')], rows: [{ title: 'П', id: 'П-1', values: { n: long } }] })
    const card = screen.getByRole('listitem')
    const clamped = Array.from(card.querySelectorAll<HTMLElement>('span')).find((s) => s.style.webkitLineClamp === '2')
    expect(clamped).toBeTruthy()
    expect(clamped?.textContent).toContain('Очень длинное примечание.')
  })
})

describe('ProgramCarousel: равная высота', () => {
  it('лента items-stretch, у карточки нет фиксированной высоты, «Подробнее» с mt-auto', () => {
    const { strip } = setup()
    expect(strip.className).toContain('items-stretch')
    const card = screen.getAllByRole('listitem')[0]
    expect(card?.className).not.toMatch(/(^|\s)h-\[?\d/)
    expect(buttonNamed(/Подробнее/).closest('.mt-auto')).toBeTruthy()
  })
})

describe('ProgramCarousel: карточка v3', () => {
  const col = (key: string, label: string, format: ProgramColumn['format'] = 'text'): ProgramColumn => ({
    key,
    label,
    align: format === 'text' ? 'left' : 'right',
    format,
  })
  const cols = [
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
  const full: ProgramRow = {
    title: 'Предпринимательство',
    id: 'ПРГ-0160',
    values: {
      price: '180 000–460 000 ₽ в год, первый год',
      formats_short: 'Очно, вечером',
      formats: 'ПКО, ПВО очная',
      durations: '4 г',
      admission_bases: '11 кл.',
      government_support: true,
      direction: 'Менеджмент',
      direction_code: '38.03.02',
      org: 'Синергия',
    },
  }

  it('цена крупно с периодом, под названием id, направление и код', () => {
    setup({ columns: cols, rows: [full] })
    const card = screen.getByRole('listitem')
    expect(within(card).getByText('180 000–460 000 ₽')).toBeTruthy()
    expect(within(card).getByText('в год, первый год')).toBeTruthy()
    expect(within(card).getByText('ПРГ-0160, Менеджмент 38.03.02')).toBeTruthy()
  })

  it('ключевые поля на виду, остальное под «Ещё N полей»; чип господдержки', () => {
    setup({ columns: cols, rows: [full] })
    const card = screen.getByRole('listitem')
    expect(within(card).getByText('Очно, вечером')).toBeTruthy()
    expect(within(card).getByText('4 г')).toBeTruthy()
    expect(within(card).getByText('11 кл.')).toBeTruthy()
    expect(within(card).getByText('Господдержка')).toBeTruthy()
    expect(within(card).queryByText('Организация')).toBeNull()
    expect(within(card).getByRole('button', { name: 'Ещё 2 поля' })).toBeTruthy()
  })

  it('раскрытие показывает остальное, «Свернуть» прячет; другие карточки не затронуты', async () => {
    setup({ columns: cols, rows: [full, { ...full, title: 'Вторая', id: 'ПРГ-0161' }] })
    const [first, second] = screen.getAllByRole('listitem')
    if (!first || !second) throw new Error('cards')
    const toggle = within(first).getByRole('button', { name: 'Ещё 2 поля' })
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    await userEvent.click(toggle)
    expect(within(first).getByText('Организация')).toBeTruthy()
    expect(within(first).getByText('ПКО, ПВО очная')).toBeTruthy()
    expect(within(second).queryByText('Организация')).toBeNull()
    await userEvent.click(within(first).getByRole('button', { name: 'Свернуть' }))
    expect(within(first).queryByText('Организация')).toBeNull()
  })

  it('нет цены и нет остальных полей: ни блока цены, ни «Ещё»', () => {
    setup({ columns: cols, rows: [{ title: 'П', id: 'ПРГ-0001', values: { durations: '4 г' } }] })
    const card = screen.getByRole('listitem')
    expect(within(card).queryByText(/₽/)).toBeNull()
    expect(within(card).queryByRole('button', { name: /Ещё/ })).toBeNull()
  })

  it('кнопки «Цены» и «Документы» без провайдера не показываются', () => {
    setup({ columns: cols, rows: [full] })
    expect(screen.queryByRole('button', { name: /^Цены/ })).toBeNull()
    expect(screen.queryByRole('button', { name: /^Документы/ })).toBeNull()
  })

  it('старый ответ без formats_short: на виду полная форма', () => {
    setup({ columns: cols.filter((c) => c.key !== 'formats_short'), rows: [full] })
    expect(within(screen.getByRole('listitem')).getByText('ПКО, ПВО очная')).toBeTruthy()
  })
})
