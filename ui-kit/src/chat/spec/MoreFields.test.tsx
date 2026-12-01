import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { ChatSearchQueryContext } from '../chat-search-context'
import type { ProgramField } from './program-data'
import { MoreFields, moreFieldsLabel } from './MoreFields'

const field = (i: number): ProgramField => ({ label: `Поле ${String(i)}`, value: `значение ${String(i)}`, format: 'text' })
const fields = (count: number) => Array.from({ length: count }, (_, i) => field(i + 1))

describe('moreFieldsLabel', () => {
  it.each([
    [1, 'Ещё 1 поле'],
    [2, 'Ещё 2 поля'],
    [4, 'Ещё 4 поля'],
    [5, 'Ещё 5 полей'],
    [11, 'Ещё 11 полей'],
    [12, 'Ещё 12 полей'],
    [21, 'Ещё 21 поле'],
    [22, 'Ещё 22 поля'],
  ])('%i -> %s', (count, label) => {
    expect(moreFieldsLabel(count)).toBe(label)
  })
})

describe('MoreFields', () => {
  it('свёрнуто: кнопка «Ещё N полей» с aria-expanded=false, полей нет в DOM', () => {
    render(<MoreFields fields={fields(4)} />)
    const button = screen.getByRole('button', { name: 'Ещё 4 поля' })
    expect(button.getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByText('Поле 1')).toBeNull()
  })

  it('раскрывает поля подписями и значениями, кнопка становится «Свернуть»', async () => {
    render(<MoreFields fields={fields(3)} />)
    await userEvent.click(screen.getByRole('button', { name: 'Ещё 3 поля' }))
    const button = screen.getByRole('button', { name: 'Свернуть' })
    expect(button.getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByText('Поле 1')).toBeTruthy()
    expect(screen.getByText('значение 3')).toBeTruthy()
    const panel = document.getElementById(button.getAttribute('aria-controls') ?? '')
    expect(panel?.textContent).toContain('Поле 2')
  })

  it('«Свернуть» прячет поля обратно', async () => {
    render(<MoreFields fields={fields(2)} />)
    await userEvent.click(screen.getByRole('button', { name: 'Ещё 2 поля' }))
    await userEvent.click(screen.getByRole('button', { name: 'Свернуть' }))
    expect(screen.queryByText('Поле 1')).toBeNull()
    expect(screen.getByRole('button', { name: 'Ещё 2 поля' }).getAttribute('aria-expanded')).toBe('false')
  })

  it('нет полей: нет кнопки, слоты before и after остаются', () => {
    render(<MoreFields fields={[]} before={<span>до</span>} after={<span>после</span>} />)
    expect(screen.queryByRole('button')).toBeNull()
    expect(screen.getByText('до')).toBeTruthy()
    expect(screen.getByText('после')).toBeTruthy()
  })

  it('кнопка стоит между before и after', () => {
    render(<MoreFields fields={fields(1)} before={<span>до</span>} after={<span>после</span>} />)
    const text = screen.getByRole('button', { name: 'Ещё 1 поле' }).parentElement?.textContent
    expect(text).toBe('доЕщё 1 полепосле')
  })

  it('флаг в значении показывается чипом без «Да»', async () => {
    render(<MoreFields fields={[{ label: 'Господдержка', value: true, format: 'flag' }]} />)
    await userEvent.click(screen.getByRole('button'))
    expect(screen.getAllByText('Господдержка').length).toBeGreaterThan(0)
    expect(screen.queryByText('Да')).toBeNull()
  })

  it('поиск по чату подсвечивает совпадения в раскрытых полях', async () => {
    const { container } = render(
      <ChatSearchQueryContext.Provider value="значение 2">
        <MoreFields fields={fields(2)} />
      </ChatSearchQueryContext.Provider>,
    )
    await userEvent.click(screen.getByRole('button'))
    expect(container.querySelectorAll('mark[data-chat-match]')).toHaveLength(1)
  })

  it('длинный текст в раскрытом поле сокращается до 2 строк', async () => {
    const long: ProgramField = { label: 'Примечание', value: 'длинное примечание '.repeat(40), format: 'text' }
    render(<MoreFields fields={[long]} />)
    await userEvent.click(screen.getByRole('button', { name: 'Ещё 1 поле' }))
    const clamped = screen.getByText(/длинное примечание/).closest('[style*="line-clamp"]')
    if (!(clamped instanceof HTMLElement)) throw new Error('элемент с line-clamp не найден')
    expect(clamped.style.getPropertyValue('-webkit-line-clamp') || clamped.style.webkitLineClamp).toBe('2')
  })
})
