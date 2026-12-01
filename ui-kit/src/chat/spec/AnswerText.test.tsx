import { render, screen } from '@testing-library/react'
import { parseSpecStream } from 'generative-frame/spec'
import { describe, expect, it } from 'vitest'
import { LayoutModeProvider } from '../../layout/layout-mode'
import { AnswerText } from './AnswerText'
import { splitAnswer } from './split-answer'

const patch = (value: object) => JSON.stringify(value)

function tableBlock(id: string, title: string, extra = '', component = 'ProgramList'): string {
  return [
    '```spec',
    patch({ op: 'add', path: '/root', value: id }),
    patch({
      op: 'add',
      path: `/elements/${id}`,
      value: {
        type: component,
        props: { title, columns: [{ key: 'a', label: 'Колонка' }], rows: [{ title: 'Программа', values: { a: 'значение' } }] },
        children: [],
      },
    }),
    extra,
    '```',
  ]
    .filter((line) => line !== '')
    .join('\n')
}

function cardBlock(id: string, title: string): string {
  return specBlock([
    patch({ op: 'add', path: '/root', value: id }),
    patch({
      op: 'add',
      path: `/elements/${id}`,
      value: { type: 'ProgramCard', props: { title, subtitle: 'КРС-1', fields: [{ label: 'Форма', value: 'Очно' }] }, children: [] },
    }),
  ])
}

function specBlock(lines: string[]): string {
  return ['```spec', ...lines, '```'].join('\n')
}

describe('library behaviour (inline mode)', () => {
  it('merges prose and lets the last block win, so the widget position is lost', () => {
    const text = `До\n${tableBlock('t1', 'Первая')}\nМежду\n${tableBlock('t2', 'Вторая')}\nПосле`
    const result = parseSpecStream(text, { mode: 'inline' })
    expect(result.text).toBe('До\nМежду\nПосле')
    expect(result.spec.root).toBe('t2')
    expect(Object.keys(result.spec.elements)).toEqual(['t1', 't2'])
  })
})

describe('splitAnswer', () => {
  it('keeps the order of prose and blocks', () => {
    const segments = splitAnswer(`До\n${tableBlock('t1', 'Т')}\nПосле`)
    expect(segments.map((s) => s.kind)).toEqual(['prose', 'spec', 'prose'])
  })

  it('treats an unclosed fence as an open block and bare patch lines as a block', () => {
    expect(splitAnswer('Текст\n```spec\n{"op":"add"')).toEqual([
      { kind: 'prose', text: 'Текст' },
      { kind: 'spec', body: '{"op":"add"', closed: false },
    ])
    expect(splitAnswer('a\n{"op":"x"}\n{"op":"y"}\nb').map((s) => s.kind)).toEqual(['prose', 'spec', 'prose'])
  })
})

describe('AnswerText', () => {
  it('renders plain markdown without spec as a single bubble', () => {
    const { container } = render(<AnswerText text={'**жирный** текст'} />)
    expect(container.children).toHaveLength(1)
    expect(container.querySelector('.markdown strong')?.textContent).toBe('жирный')
    expect(screen.queryByRole('list')).toBeNull()
  })

  it('renders text, table, text in the source order', () => {
    const { container } = render(<AnswerText text={`Вывод сверху\n${tableBlock('t1', 'Итоги')}\nКомментарий снизу`} />)
    const order = Array.from(container.querySelectorAll('.markdown, [role="list"]')).map((el) =>
      el.getAttribute('role') === 'list' ? 'table' : el.textContent,
    )
    expect(order).toEqual(['Вывод сверху', 'table', 'Комментарий снизу'])
    expect(screen.getByRole('list', { name: 'Итоги' })).toBeTruthy()
  })

  it('keeps the table inside the same bubble as the text around it', () => {
    const { container } = render(<AnswerText text={`Вывод сверху\n${tableBlock('t1', 'Итоги')}\nКомментарий снизу`} />)
    expect(container.children).toHaveLength(1)
    const bubble = container.firstElementChild
    expect(bubble?.querySelectorAll('.markdown')).toHaveLength(2)
    expect(bubble?.contains(screen.getByRole('list', { name: 'Итоги' }))).toBe(true)
  })

  it('renders two blocks as two tables', () => {
    render(<AnswerText text={`${tableBlock('t1', 'Первая')}\nмежду\n${tableBlock('t2', 'Вторая')}`} />)
    expect(screen.getByRole('list', { name: 'Первая' })).toBeTruthy()
    expect(screen.getByRole('list', { name: 'Вторая' })).toBeTruthy()
  })

  it('skips an invalid patch line instead of breaking the answer', () => {
    render(<AnswerText text={tableBlock('t1', 'Живая', 'это не json')} />)
    expect(screen.getByRole('list', { name: 'Живая' })).toBeTruthy()
  })

  it('does not crash on an unclosed block while streaming', () => {
    const open = `Вывод\n${tableBlock('t1', 'Часть').replace(/\n```$/, '')}\n{"op":"add","pa`
    const { container } = render(<AnswerText text={open} streaming />)
    expect(screen.getByRole('list', { name: 'Часть' })).toBeTruthy()
    expect(container.textContent).not.toContain('{"op"')
  })

  it('renders nothing for a block without a valid spec while streaming', () => {
    const { container } = render(<AnswerText text={'Текст\n```spec\n{"op":"add","pa'} streaming />)
    expect(container.querySelector('pre')).toBeNull()
    expect(container.textContent).toBe('Текст')
  })

  it('shows the source of a finished block without a valid spec as code', () => {
    const { container } = render(<AnswerText text={'Текст\n```spec\nмусор\n```\nхвост'} />)
    expect(container.querySelector('pre code')?.textContent).toBe('мусор')
    expect(screen.getByText('хвост')).toBeTruthy()
  })

  it('a plain answer stays one markdown bubble, an answer with a block is one bubble with the block inside', () => {
    const plain = render(<AnswerText text="Просто текст" />)
    expect(plain.container.children).toHaveLength(1)
    expect(plain.container.querySelector('table')).toBeNull()
    plain.unmount()
    const { container } = render(<AnswerText text={tableBlock('t1', 'Итоги')} />)
    expect(container.children).toHaveLength(1)
    expect(container.firstElementChild?.contains(screen.getByRole('list', { name: 'Итоги' }))).toBe(true)
  })

  it('patch-like lines inside an ordinary code fence stay a plain answer', () => {
    const text = `Пример патча:\n\`\`\`json\n{"op":"add","path":"/root","value":"a"}\n\`\`\``
    const { container } = render(<AnswerText text={text} />)
    expect(container.children).toHaveLength(1)
    expect(container.querySelector('pre code')?.textContent).toContain('"op":"add"')
    expect(screen.queryByRole('note')).toBeNull()
  })

  it('does not flash an incomplete opening line while streaming', () => {
    const { container } = render(<AnswerText text={'Вывод\n``'} streaming />)
    expect(container.textContent).toBe('Вывод')
  })

  describe('placeholders', () => {
    it('replaces an unknown component with a neutral placeholder', () => {
      render(<AnswerText text={`До\n${tableBlock('t1', 'X', '', 'Chart')}\nПосле`} />)
      expect(screen.getByRole('note').textContent).toContain('Не удалось показать блок')
      expect(screen.getByText('До')).toBeTruthy()
      expect(screen.getByText('После')).toBeTruthy()
    })

    it('replaces a block with invalid data with a placeholder', () => {
      const text = specBlock([
        patch({ op: 'add', path: '/root', value: 'p' }),
        patch({ op: 'add', path: '/elements/p', value: { type: 'ProgramList', props: { columns: 'нет' }, children: [] } }),
      ])
      render(<AnswerText text={text} />)
      expect(screen.getByRole('note')).toBeTruthy()
    })

    it('shows the source as code when the finished block has no usable content', () => {
      const { container } = render(<AnswerText text={'```spec\nмусор\n```'} />)
      expect(container.querySelector('pre code')?.textContent).toBe('мусор')
      expect(screen.queryByRole('note')).toBeNull()
    })

    it('shows HTML in values as text', () => {
      const text = specBlock([
        patch({ op: 'add', path: '/root', value: 'p' }),
        patch({
          op: 'add',
          path: '/elements/p',
          value: {
            type: 'ProgramList',
            props: { columns: [{ key: 'a', label: 'К' }], rows: [{ title: 'Т', values: { a: '<img src=x onerror=alert(1)>' } }] },
            children: [],
          },
        }),
      ])
      const { container } = render(<AnswerText text={text} />)
      expect(container.querySelector('img')).toBeNull()
      expect(screen.getByText('<img src=x onerror=alert(1)>')).toBeTruthy()
    })
  })
})

describe('AnswerText: ProgramList и ProgramCard', () => {
  it('текст, список, текст: список между двумя абзацами в одном пузыре', () => {
    const { container } = render(<AnswerText text={`До\n${tableBlock('t1', 'Список')}\nПосле`} />)
    const order = Array.from(container.querySelectorAll('.markdown, [role="list"]')).map((el) =>
      el.getAttribute('role') === 'list' ? 'table' : el.textContent,
    )
    expect(order).toEqual(['До', 'table', 'После'])
  })

  it('список и карточка в одном ответе', () => {
    render(<AnswerText text={`${tableBlock('t1', 'Список')}\nмежду\n${cardBlock('c1', 'Менеджмент')}`} />)
    expect(screen.getByRole('list', { name: 'Список' })).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Менеджмент' })).toBeTruthy()
  })

  it('Table из спайка больше не в каталоге: заглушка', () => {
    render(<AnswerText text={tableBlock('t1', 'X', '', 'Table')} />)
    expect(screen.getByRole('note')).toBeTruthy()
  })

  it('один и тот же текст: desktop даёт таблицу, mobile карусель', () => {
    const text = tableBlock('t1', 'Список')
    const desktop = render(
      <LayoutModeProvider mode="desktop">
        <AnswerText text={text} />
      </LayoutModeProvider>,
    )
    expect(screen.getByRole('list')).toBeTruthy()
    desktop.unmount()
    render(
      <LayoutModeProvider mode="mobile">
        <AnswerText text={text} />
      </LayoutModeProvider>,
    )
    expect(screen.getByRole('group', { name: 'Список' }).getAttribute('aria-roledescription')).toBe('карусель')
  })

  it('частично некорректный список: битая строка пропущена, остальное показано', () => {
    const props = {
      title: 'Частично',
      columns: [{ key: 'a', label: 'Колонка', format: 'currency' }],
      rows: [{ title: 'Первая', values: { a: 'x' } }, { values: { a: 'y' } }, { title: 'Третья', values: { a: 'z' } }],
      visibleRows: 30,
    }
    const text = specBlock([
      patch({ op: 'add', path: '/root', value: 'p' }),
      patch({ op: 'add', path: '/elements/p', value: { type: 'ProgramList', props, children: [] } }),
    ])
    render(<AnswerText text={text} />)
    expect(screen.queryByRole('note')).toBeNull()
    expect(screen.getByRole('list', { name: 'Частично' })).toBeTruthy()
    expect(screen.getByText('Первая')).toBeTruthy()
    expect(screen.getByText('Третья')).toBeTruthy()
  })

  function block(type: string, props: object): string {
    return specBlock([
      patch({ op: 'add', path: '/root', value: 'b' }),
      patch({ op: 'add', path: '/elements/b', value: { type, props, children: [] } }),
    ])
  }

  it('список без пригодных колонок показывает заглушку, а не пустое место', () => {
    render(<AnswerText text={block('ProgramList', { columns: [{ label: 'Цена' }], rows: [{ title: 'А', values: {} }] })} />)
    expect(screen.getByRole('note')).toBeTruthy()
    expect(screen.queryByText('Нет данных')).toBeNull()
  })

  it('список, где ни у одной строки нет названия, показывает заглушку, а не «Нет данных»', () => {
    const props = { columns: [{ key: 'a', label: 'Цена' }], rows: [{ values: { a: 1 } }, { values: { a: 2 } }] }
    render(<AnswerText text={block('ProgramList', props)} />)
    expect(screen.getByRole('note')).toBeTruthy()
    expect(screen.queryByText('Нет данных')).toBeNull()
  })

  it('список без программ по-прежнему показывает «Нет данных»', () => {
    render(<AnswerText text={block('ProgramList', { columns: [{ key: 'a', label: 'Цена' }], rows: [] })} />)
    expect(screen.getByText('Нет данных')).toBeTruthy()
    expect(screen.queryByRole('note')).toBeNull()
  })

  it('число видимых строк вне диапазона заменяется значением по умолчанию', () => {
    const rows = Array.from({ length: 25 }, (_, i) => ({ title: `Программа ${String(i + 1)}`, values: { a: i } }))
    render(<AnswerText text={block('ProgramList', { columns: [{ key: 'a', label: 'Номер' }], rows, visibleRows: 30 })} />)
    expect(screen.getByText('Программа 3')).toBeTruthy()
    expect(screen.queryByText('Программа 4')).toBeNull()
    expect(screen.getByRole('button', { name: /Показать ещё 22/ })).toBeTruthy()
  })

  it('карточка с одним битым полем показывает остальные поля', () => {
    const props = { title: 'Маркетинг', fields: [{ label: 'Форма', value: 'Очно' }, { value: 'без подписи' }] }
    render(<AnswerText text={block('ProgramCard', props)} />)
    expect(screen.queryByRole('note')).toBeNull()
    expect(screen.getByText('Маркетинг')).toBeTruthy()
    expect(screen.getByText('Очно')).toBeTruthy()
  })

  it('карточка, где все поля непригодны, показывает заглушку', () => {
    render(<AnswerText text={block('ProgramCard', { title: 'Маркетинг', fields: [{ value: 'без подписи' }] })} />)
    expect(screen.getByRole('note')).toBeTruthy()
    expect(screen.queryByText('Маркетинг')).toBeNull()
  })
})
