import type { ChatModelAdapter } from '@assistant-ui/react'
import { render, screen } from '@testing-library/react'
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
  it('desktop: таблица, без карусели', () => {
    widget('desktop', { title: 'Бакалавриат', columns, rows })
    expect(screen.getByRole('table', { name: 'Бакалавриат' })).toBeTruthy()
    expect(screen.queryByRole('group', { name: 'Бакалавриат' })).toBeNull()
  })

  it.each<LayoutMode>(['tablet', 'mobile'])('%s: карусель, без таблицы', (mode) => {
    widget(mode, { title: 'Бакалавриат', columns, rows })
    expect(screen.getByRole('group', { name: 'Бакалавриат' })).toBeTruthy()
    expect(screen.queryByRole('table')).toBeNull()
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
