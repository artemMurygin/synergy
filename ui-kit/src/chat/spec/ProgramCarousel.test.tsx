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

  it('the mini card shows the title, the id and the first three columns only', () => {
    setup()
    const card = screen.getAllByRole('listitem')[0]
    if (!card) throw new Error('no card')
    expect(within(card).getByText('Программа 1')).toBeTruthy()
    expect(within(card).getByText('КРС-1')).toBeTruthy()
    expect(within(card).getByText('Форма')).toBeTruthy()
    expect(within(card).getByText('Срок')).toBeTruthy()
    expect(within(card).getByText('Стоимость')).toBeTruthy()
    expect(within(card).getByText(/1\s000/)).toBeTruthy()
    expect(within(card).queryByText('Лишняя')).toBeNull()
    expect(within(card).getByRole('button', { name: /Подробнее/ })).toBeTruthy()
  })

  it('with fewer than three columns shows as many as there are; empty value is a dash', () => {
    setup({ columns: columns.slice(0, 2), rows: [{ title: 'А', id: undefined, values: { form: null } }] })
    const card = screen.getByRole('listitem')
    expect(within(card).getAllByText(/^(Форма|Срок)$/)).toHaveLength(2)
    expect(within(card).getAllByText('—')).toHaveLength(2)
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
    const { strip } = setup()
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
