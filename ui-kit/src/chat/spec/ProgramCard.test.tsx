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

  it('список «подпись: значение» в порядке агента, пустое поле отбрасывается', () => {
    widget(card)
    const terms = screen.getAllByRole('term').map((t) => t.textContent)
    expect(terms.slice(0, 2)).toEqual(['Организация', 'Первый год'])
    const values = screen.getAllByRole('definition').map((d) => d.textContent)
    expect(values[0]).toBe('Университет «Синергия»')
  })

  it('секции: заголовок и поля, значения по форматам таблицы', () => {
    widget(card)
    const section = screen.getByRole('group', { name: 'Стоимость' })
    const values = within(section).getAllByRole('definition').map((d) => d.textContent)
    expect(values[0]).toMatch(/^189\s000\s₽$/)
    expect(values[1]).toMatch(/12,5\s?%/)
    expect(screen.getByRole('group', { name: 'Испытания' })).toBeTruthy()
  })

  it('длинное значение показывается целиком', () => {
    widget({ title: 'Т', fields: [{ label: 'Адрес', value: 'x'.repeat(300) }] })
    expect(screen.getByRole('definition').textContent).toBe('x'.repeat(300))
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

describe('ProgramCard: текст секций и признак', () => {
  it('выводит text секции без fields', () => {
    widget({ title: 'П', fields: [], sections: [{ title: 'О программе', text: 'Длинное описание' }] })
    expect(screen.getByText('Длинное описание')).toBeTruthy()
    expect(screen.queryByRole('note')).toBeNull()
  })

  it('кривое поле при секции с текстом не даёт заглушку', () => {
    widget({
      title: 'Психология',
      fields: [{ label: 'Цена', value: {} }],
      sections: [{ title: 'О программе', text: 'Описание' }],
    })
    expect(screen.queryByRole('note')).toBeNull()
    expect(screen.getByText('Описание')).toBeTruthy()
  })

  it('признак показывается подписью без «Да»', () => {
    widget({ title: 'П', fields: [{ label: 'Господдержка', value: true, format: 'flag' }] })
    expect(screen.getAllByText('Господдержка').length).toBe(2)
    expect(screen.queryByText('Да')).toBeNull()
  })
})

describe('ProgramCard: полная карточка «Подробнее»', () => {
  const full = {
    title: 'Предпринимательство',
    subtitle: 'ПРГ-0160 · бакалавриат · 38.03.02 Менеджмент',
    fields: [
      { label: 'Организация', value: 'Синергия' },
      { label: 'Господдержка', value: true, format: 'flag' },
      { label: 'Направление', value: 'Менеджмент' },
    ],
    sections: [
      {
        title: 'Стоимость',
        fields: [{ label: 'Первый год', value: 189000, format: 'rub' }],
        text: 'Описание стоимости',
      },
      { title: 'О программе', text: 'Текст о программе' },
      { title: 'Испытания', fields: [{ label: 'Математика', value: 'ЕГЭ, от 39 баллов' }] },
    ],
  }

  it('Все сведения: секции в порядке агента, поля, затем текст, признак чипом', () => {
    widget(full)
    const titles = screen.getAllByRole('group').map((g) => g.getAttribute('aria-label'))
    expect(titles).toEqual(['Стоимость', 'О программе', 'Испытания'])
    const cost = screen.getByRole('group', { name: 'Стоимость' })
    const text = within(cost).getByText('Описание стоимости')
    const value = within(cost).getByRole('definition')
    expect(value.compareDocumentPosition(text) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getAllByText('Господдержка').length).toBe(2)
    expect(screen.getByText('Текст о программе')).toBeTruthy()
  })

  it('Пустая секция: без полей и текста не показывается, пустые поля скрыты', () => {
    widget({
      title: 'П',
      fields: [{ label: 'Срок', value: '' }, { label: 'Господдержка', value: false, format: 'flag' }, { label: 'Форма', value: 'Очная' }],
      sections: [
        { title: 'Пустая', fields: [{ label: 'X', value: null }], text: '  ' },
        { title: 'Есть', text: 'Содержимое' },
      ],
    })
    expect(screen.queryByRole('group', { name: 'Пустая' })).toBeNull()
    expect(screen.getByRole('group', { name: 'Есть' })).toBeTruthy()
    expect(screen.getAllByRole('term').map((t) => t.textContent)).toEqual(['Форма'])
  })

  it('Длинный текст секции: ограничен ClampText, значения полей целиком', () => {
    const longValue = 'в'.repeat(400)
    widget({
      title: 'П',
      fields: [{ label: 'Адрес', value: longValue }],
      sections: [{ title: 'О программе', text: 'слово '.repeat(200) }],
    })
    expect(screen.getByRole('definition').textContent).toBe(longValue)
    const clamped = screen.getByText(/слово/)
    expect(clamped.style.webkitLineClamp || clamped.getAttribute('style')).toContain('4')
  })

  it('Карточка курса: тот же компонент, подзаголовок КРС-', () => {
    widget({
      title: 'Экономика предприятий',
      subtitle: 'КРС-0023 · курс профессиональной переподготовки',
      fields: [{ label: 'Организация', value: 'Синергия' }],
      sections: [{ title: 'Для кого', text: 'Для экономистов' }],
    })
    expect(screen.getByRole('heading', { name: 'Экономика предприятий' })).toBeTruthy()
    expect(screen.getByText(/^КРС-0023/)).toBeTruthy()
    expect(screen.getByRole('group', { name: 'Для кого' })).toBeTruthy()
  })
})

describe('ProgramCard: ссылки', () => {
  it('Ссылка в тексте поля: ведёт на адрес, target=_blank, текст вокруг остаётся текстом', () => {
    widget({
      title: 'П',
      fields: [{ label: 'Учебный план', value: 'Предпринимательство: https://drive.google.com/drive/folders/18cG?ths=true' }],
      sections: [{ title: 'Документы', text: 'Презентация https://a.ru/p.' }],
    })
    const links = screen.getAllByRole('link')
    expect(links).toHaveLength(2)
    expect(links[0]?.getAttribute('href')).toBe('https://drive.google.com/drive/folders/18cG?ths=true')
    expect(links[0]?.getAttribute('target')).toBe('_blank')
    expect(links[1]?.getAttribute('href')).toBe('https://a.ru/p')
    expect(screen.getByRole('definition').textContent).toContain('Предпринимательство: ')
  })

  it('Ссылка в поле: значение не обрезается, текст подсвечивается поиском', () => {
    widget(
      { title: 'П', fields: [{ label: 'План', value: 'Предпринимательство: https://a.ru/x' }] },
      'Предприн',
    )
    expect(document.querySelector('mark')).not.toBeNull()
    expect(screen.getByRole('link')).toBeTruthy()
  })

  it('Небезопасная схема: javascript: остаётся текстом', () => {
    widget({
      title: 'П',
      fields: [{ label: 'План', value: 'javascript:alert(1)' }],
      sections: [{ title: 'С', text: 'data:text/html,hi' }],
    })
    expect(screen.queryByRole('link')).toBeNull()
    expect(screen.getByRole('definition').textContent).toBe('javascript:alert(1)')
  })
})
