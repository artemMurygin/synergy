import { render, screen } from '@testing-library/react'
import { parseSpecStream } from 'generative-frame/spec'
import { describe, expect, it } from 'vitest'
import { AnswerText } from './AnswerText'
import { splitAnswer } from './split-answer'

const patch = (value: object) => JSON.stringify(value)

function tableBlock(id: string, title: string, extra = ''): string {
  return [
    '```spec',
    patch({ op: 'add', path: '/root', value: id }),
    patch({
      op: 'add',
      path: `/elements/${id}`,
      value: {
        type: 'Table',
        props: { title, columns: [{ key: 'a', label: 'Колонка' }], rows: [{ a: 'значение' }] },
        children: [],
      },
    }),
    extra,
    '```',
  ]
    .filter((line) => line !== '')
    .join('\n')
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
    expect(screen.queryByRole('table')).toBeNull()
  })

  it('renders text, table, text in the source order', () => {
    const { container } = render(<AnswerText text={`Вывод сверху\n${tableBlock('t1', 'Итоги')}\nКомментарий снизу`} />)
    const order = Array.from(container.querySelectorAll('.markdown, table')).map((el) =>
      el.tagName === 'TABLE' ? 'table' : el.textContent,
    )
    expect(order).toEqual(['Вывод сверху', 'table', 'Комментарий снизу'])
    expect(screen.getByRole('table', { name: 'Итоги' })).toBeTruthy()
  })

  it('keeps the table inside the same bubble as the text around it', () => {
    const { container } = render(<AnswerText text={`Вывод сверху\n${tableBlock('t1', 'Итоги')}\nКомментарий снизу`} />)
    expect(container.children).toHaveLength(1)
    const bubble = container.firstElementChild
    expect(bubble?.querySelectorAll('.markdown')).toHaveLength(2)
    expect(bubble?.contains(screen.getByRole('table', { name: 'Итоги' }))).toBe(true)
  })

  it('renders two blocks as two tables', () => {
    render(<AnswerText text={`${tableBlock('t1', 'Первая')}\nмежду\n${tableBlock('t2', 'Вторая')}`} />)
    expect(screen.getByRole('table', { name: 'Первая' })).toBeTruthy()
    expect(screen.getByRole('table', { name: 'Вторая' })).toBeTruthy()
  })

  it('skips an invalid patch line instead of breaking the answer', () => {
    render(<AnswerText text={tableBlock('t1', 'Живая', 'это не json')} />)
    expect(screen.getByRole('table', { name: 'Живая' })).toBeTruthy()
  })

  it('does not crash on an unclosed block while streaming', () => {
    const open = `Вывод\n${tableBlock('t1', 'Часть').replace(/\n```$/, '')}\n{"op":"add","pa`
    const { container } = render(<AnswerText text={open} streaming />)
    expect(screen.getByRole('table', { name: 'Часть' })).toBeTruthy()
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
})
