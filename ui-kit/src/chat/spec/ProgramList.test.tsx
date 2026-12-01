import type { ChatModelAdapter } from '@assistant-ui/react'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { createStateStore } from 'generative-frame/spec'
import { describe, expect, it } from 'vitest'
import { LayoutModeProvider, type LayoutMode } from '../../layout/layout-mode'
import { RuntimeHarness } from '../test-helpers'
import { ProgramList } from './ProgramList'

const adapter: ChatModelAdapter = {
  async *run() {
    await Promise.resolve()
    yield { content: [{ type: 'text', text: 'ok' }] }
  },
}

type WidgetProps = Parameters<typeof ProgramList>[0]

const columns = [
  { key: 'form', label: 'Форма' },
  { key: 'price', label: 'Стоимость', format: 'rub' },
]
const rows = [
  { title: 'Менеджмент', id: 'КРС-1', values: { form: 'Очно', price: 1000 } },
  { title: 'Экономика', id: 'КРС-2', values: { form: 'Заочно', price: 2000 } },
]

function widget(mode: LayoutMode, props: Record<string, unknown>) {
  const full: WidgetProps = {
    id: 'p',
    element: { type: 'ProgramList' },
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
    <RuntimeHarness adapter={adapter}>
      <LayoutModeProvider mode={mode}>
        <ProgramList {...full} />
      </LayoutModeProvider>
    </RuntimeHarness>,
  )
}

describe('ProgramList: раскладка по режиму', () => {
  it('desktop: строки, без карусели', () => {
    widget('desktop', { title: 'Бакалавриат', columns, rows })
    expect(screen.getByRole('list', { name: 'Бакалавриат' })).toBeTruthy()
    expect(screen.getAllByRole('listitem')).toHaveLength(2)
    expect(screen.queryByRole('group', { name: 'Бакалавриат' })).toBeNull()
  })

  it.each<LayoutMode>(['tablet', 'mobile'])('%s: карусель, без таблицы', (mode) => {
    widget(mode, { title: 'Бакалавриат', columns, rows })
    expect(screen.getByRole('group', { name: 'Бакалавриат' })).toBeTruthy()
    expect(screen.queryByRole('table')).toBeNull()
    expect(screen.queryByText(/Показать ещё/)).toBeNull()
  })

  it('один и тот же список даёт обе раскладки с теми же программами', () => {
    const desktop = widget('desktop', { columns, rows })
    expect(screen.getByText('Менеджмент')).toBeTruthy()
    expect(screen.getByText('Экономика')).toBeTruthy()
    desktop.unmount()
    widget('mobile', { columns, rows })
    expect(screen.getByText('Менеджмент')).toBeTruthy()
    expect(screen.getByText('Экономика')).toBeTruthy()
  })

  it.each<LayoutMode>(['desktop', 'tablet', 'mobile'])('%s: список без программ показывает «Нет данных»', (mode) => {
    widget(mode, { title: 'Пусто', columns, rows: [] })
    expect(screen.getByText('Нет данных')).toBeTruthy()
    expect(screen.queryByRole('table')).toBeNull()
    expect(screen.queryByRole('list')).toBeNull()
  })

  it('невалидные данные показывают заглушку', () => {
    widget('desktop', { columns: 'нет' })
    expect(screen.getByRole('note').textContent).toBe('Не удалось показать блок')
  })
})

describe('ProgramList: группы по уровню', () => {
  const grouped = [
    { title: 'Б1', id: 'П-1', group: 'Бакалавриат', values: { form: 'Очно', price: 1 } },
    { title: 'М1', id: 'П-2', group: 'Магистратура', values: { form: 'Очно', price: 2 } },
    { title: 'Б2', id: 'П-3', group: 'Бакалавриат', values: { form: 'Заочно', price: 3 } },
  ]

  it('desktop: отдельный список строк на группу с заголовком и счётчиком', () => {
    widget('desktop', { columns, rows: grouped })
    expect(screen.getAllByRole('list')).toHaveLength(2)
    expect(screen.getByRole('group', { name: 'Бакалавриат' })).toBeTruthy()
    expect(screen.getAllByRole('heading', { level: 4 }).map((h) => h.textContent)).toContain('Бакалавриат · 2')
    expect(screen.getAllByRole('heading', { level: 4 }).map((h) => h.textContent)).toContain('Магистратура · 1')
  })

  it('mobile: отдельная карусель на группу', () => {
    widget('mobile', { columns, rows: grouped })
    expect(screen.getAllByRole('list')).toHaveLength(2)
    expect(screen.getAllByRole('group').filter((el) => el.getAttribute('aria-roledescription') === 'карусель')).toHaveLength(2)
    expect(screen.getAllByRole('heading', { level: 4 }).map((h) => h.textContent)).toContain('Бакалавриат · 2')
  })

  it('колонки скрываются по группе', () => {
    const cols = [
      { key: 'durations', label: 'Срок' },
      { key: 'admission_bases', label: 'База' },
    ]
    const mixed = [
      { title: 'Б', group: 'Бакалавриат', values: { durations: '4 г' } },
      { title: 'М', group: 'Магистратура', values: { admission_bases: '11 кл.' } },
    ]
    widget('desktop', { columns: cols, rows: mixed })
    const [first, second] = screen.getAllByRole('list')
    if (!first || !second) throw new Error('lists')
    expect(first.textContent).toContain('Срок')
    expect(first.textContent).not.toContain('База')
    expect(second.textContent).toContain('База')
    expect(second.textContent).not.toContain('Срок')
  })
})

describe('ProgramList: порядок групп, одна группа, курсы', () => {
  it('порядок групп — по первой записи; без group — последняя группа без заголовка', () => {
    widget('desktop', {
      columns,
      rows: [
        { title: 'М1', group: 'Магистратура', values: { form: 'Очно' } },
        { title: 'Б1', group: 'Бакалавриат', values: { form: 'Очно' } },
        { title: 'Х', values: { form: 'Очно' } },
      ],
    })
    const heads = screen.getAllByRole('heading', { level: 4 }).map((h) => h.textContent)
    expect(heads).toEqual(['Магистратура · 1', 'Бакалавриат · 1'])
    expect(screen.getAllByRole('list')).toHaveLength(3)
    expect(screen.getAllByRole('group')).toHaveLength(2)
  })

  it('одна группа: заголовка и role=group нет', () => {
    widget('desktop', { columns, rows: [{ title: 'Б1', group: 'Бакалавриат', values: { form: 'Очно' } }, { title: 'Б2', group: 'Бакалавриат', values: { form: 'Очно' } }] })
    expect(screen.queryAllByRole('group')).toHaveLength(0)
    expect(screen.queryByText(/·/)).toBeNull()
    expect(screen.getAllByRole('list')).toHaveLength(1)
  })

  it('программы и курсы: группа «Курсы» рядом с уровнями, колонки по группе', () => {
    widget('desktop', {
      columns: [...columns, { key: 'course_info', label: 'Вид и часы' }],
      rows: [
        { title: 'Б1', group: 'Бакалавриат', values: { form: 'Очно' } },
        { title: 'К1', id: 'КРС-1', group: 'Курсы', values: { course_info: '72 ч' } },
      ],
    })
    expect(screen.getByRole('group', { name: 'Курсы' })).toBeTruthy()
    const [first, second] = screen.getAllByRole('list')
    expect(first?.textContent).not.toContain('Вид и часы')
    expect(second?.textContent).toContain('Вид и часы')
    expect(second?.textContent).not.toContain('Форма')
  })

  it('спойлер работает в каждой группе отдельно', () => {
    const many = (g: string) => Array.from({ length: 4 }, (_, i) => ({ title: `${g}${String(i)}`, group: g, values: { form: 'Очно' } }))
    widget('desktop', { columns, rows: [...many('A'), ...many('B')], visibleRows: 2 })
    expect(screen.getAllByRole('button', { name: 'Показать ещё 2' })).toHaveLength(2)
  })

  it('пустой список: «Нет данных»', () => {
    widget('desktop', { columns, rows: [] })
    expect(screen.getByText('Нет данных')).toBeTruthy()
  })
})

describe('ProgramList: положение карусели в группе', () => {
  it('у каждой группы своя карусель со счётчиком; пролистывание одной не двигает другую', () => {
    const many = [
      ...[1, 2, 3].map((n) => ({ title: `Б${String(n)}`, id: `Б-${String(n)}`, group: 'Бакалавриат', values: { form: 'Очно' } })),
      ...[1, 2, 3].map((n) => ({ title: `М${String(n)}`, id: `М-${String(n)}`, group: 'Магистратура', values: { form: 'Очно' } })),
    ]
    widget('mobile', { columns, rows: many })
    const carousels = screen.getAllByRole('group', { name: /^(Бакалавриат|Магистратура)$/ }).filter(
      (el) => el.getAttribute('aria-roledescription') === 'карусель',
    )
    expect(carousels.map((el) => el.getAttribute('aria-label'))).toEqual(['Бакалавриат', 'Магистратура'])
    const [first, second] = screen.getAllByRole('list')
    if (!first || !second) throw new Error('strips')
    for (const strip of [first, second]) {
      Object.defineProperty(strip, 'clientWidth', { configurable: true, value: 348 })
      Object.defineProperty(strip, 'scrollWidth', { configurable: true, value: 3 * 288 - 8 })
      Array.from(strip.children).forEach((card, i) => {
        Object.defineProperty(card, 'offsetLeft', { configurable: true, value: i * 288 })
      })
    }
    first.scrollLeft = 288
    act(() => {
      fireEvent.scroll(first)
    })
    const counters = screen.getAllByRole('status').map((el) => el.textContent)
    expect(counters).toEqual(['2 из 3', '1 из 3'])
  })
})
