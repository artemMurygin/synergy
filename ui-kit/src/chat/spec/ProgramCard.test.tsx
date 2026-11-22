import { render, screen, within } from '@testing-library/react'
import { createStateStore } from 'generative-frame/spec'
import { describe, expect, it } from 'vitest'
import { ChatSearchQueryContext } from '../chat-search-context'
import { ProgramCard } from './ProgramCard'

type WidgetProps = Parameters<typeof ProgramCard>[0]

function widget(props: Record<string, unknown>, query = '') {
  const full: WidgetProps = {
    id: 'c',
    element: { type: 'ProgramCard' },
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
      <ProgramCard {...full} />
    </ChatSearchQueryContext.Provider>,
  )
}

const card = {
  title: 'Менеджмент организации',
  subtitle: 'КРС-0123, бакалавриат',
  fields: [
    { label: 'Организация', value: 'Университет «Синергия»' },
    { label: 'Срок', value: null },
  ],
  sections: [
    {
      title: 'Стоимость',
      fields: [
        { label: 'Первый год', value: 189000, format: 'rub' },
        { label: 'Доля', value: 12.5, format: 'percent' },
      ],
    },
    { title: 'Испытания', fields: [{ label: 'Математика', value: 'ЕГЭ, от 39 баллов' }] },
  ],
}

describe('ProgramCard', () => {
  it('показывает название и подзаголовок', () => {
    widget(card)
    expect(screen.getByRole('heading', { name: 'Менеджмент организации' })).toBeTruthy()
    expect(screen.getByText('КРС-0123, бакалавриат')).toBeTruthy()
  })

  it('без подзаголовка не рисует его', () => {
    const { container } = widget({ title: 'Только название', fields: [] })
    expect(container.textContent).toBe('Только название')
  })

  it('список «подпись: значение» в порядке агента, пустое значение — прочерк', () => {
    widget(card)
    const terms = screen.getAllByRole('term').map((t) => t.textContent)
    expect(terms.slice(0, 2)).toEqual(['Организация', 'Срок'])
    const values = screen.getAllByRole('definition').map((d) => d.textContent)
    expect(values[0]).toBe('Университет «Синергия»')
    expect(values[1]).toBe('—')
  })

  it('секции: заголовок и поля, значения по форматам таблицы', () => {
    widget(card)
    const section = screen.getByRole('group', { name: 'Стоимость' })
    const values = within(section).getAllByRole('definition').map((d) => d.textContent)
    expect(values[0]).toMatch(/^189\s000(,00)?\s₽$/)
    expect(values[1]).toMatch(/12,5\s?%/)
    expect(screen.getByRole('group', { name: 'Испытания' })).toBeTruthy()
  })

  it('длинное значение переносится и не расширяет чат', () => {
    const { container } = widget({ title: 'Т', fields: [{ label: 'Адрес', value: 'x'.repeat(300) }] })
    const root = container.firstElementChild
    expect(root?.className).toContain('min-w-0')
    expect(root?.className).toContain('max-w-full')
    expect(screen.getByRole('definition').className).toContain('break-words')
  })

  it('поиск подсвечивает текст в названии, подписях и значениях', () => {
    const { container } = widget(card, 'синергия')
    expect(Array.from(container.querySelectorAll('mark')).map((m) => m.textContent)).toEqual(['Синергия'])
    const second = widget(card, 'Менеджмент')
    expect(second.container.querySelectorAll('mark').length).toBe(1)
  })

  it('невалидные данные (нет названия) показывают заглушку', () => {
    widget({ fields: [] })
    expect(screen.getByRole('note').textContent).toBe('Не удалось показать блок')
  })

  it('без кнопки «Подробнее»', () => {
    widget(card)
    expect(screen.queryByRole('button')).toBeNull()
  })
})
