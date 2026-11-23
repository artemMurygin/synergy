import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import type { IdeaRequest } from '@/lib/schemas'
import { requestFixture } from '@/test/helpers'
import { IdeaDetailsSection } from './IdeaDetailsSection'

afterEach(cleanup)

const v2: IdeaRequest = {
  ...requestFixture,
  currentProcess: 'Строка 1\nСтрока 2 <b>жирный</b>',
  desiredOutcome: 'Агент сверяет сам',
  dataSources: '1С; таблица',
  companyBenefit: 'Меньше ошибок',
  priorUsage: { used: true, details: 'Пробовали бота в Битрикс24' }
}

describe('IdeaDetailsSection', () => {
  it('renders all blocks of the v2 questionnaire in order', () => {
    render(<IdeaDetailsSection request={v2} />)
    const titles = screen.getAllByRole('heading').map((h) => h.textContent)
    expect(titles).toEqual(['Как сейчас', 'Как хотелось бы', 'Источники данных', 'Выгода для компании', 'Пользовались раньше похожим решением'])
    expect(screen.getByText('Агент сверяет сам')).toBeTruthy()
    expect(screen.getByText('Да')).toBeTruthy()
    expect(screen.getByText('Пробовали бота в Битрикс24')).toBeTruthy()
    expect(screen.getByText('5 / нед')).toBeTruthy()
    expect(screen.getAllByRole('separator')).toHaveLength(1)
  })

  it('keeps line breaks and shows markup as plain text', () => {
    const { container } = render(<IdeaDetailsSection request={v2} />)
    const text = screen.getByText(/Строка 1/)
    expect(text.textContent).toBe('Строка 1\nСтрока 2 <b>жирный</b>')
    expect(text.className).toContain('whitespace-pre-wrap')
    expect(container.querySelector('b')).toBeNull()
  })

  it('shows only the badge when the answer is "Нет"', () => {
    render(<IdeaDetailsSection request={{ ...v2, priorUsage: { used: false, details: null } }} />)
    expect(screen.getByText('Нет')).toBeTruthy()
    expect(screen.queryByText('Да')).toBeNull()
    expect(screen.queryByText('Пробовали бота в Битрикс24')).toBeNull()
  })

  it('renders an old request with only "Как сейчас" and the numbers', () => {
    render(<IdeaDetailsSection request={{ ...requestFixture, currentProcess: 'Сверяю акты вручную' }} />)
    expect(screen.getAllByRole('heading').map((h) => h.textContent)).toEqual(['Как сейчас'])
    expect(screen.getByText('Сверяю акты вручную')).toBeTruthy()
    expect(screen.getByText('20 мин')).toBeTruthy()
    expect(screen.queryByRole('separator')).toBeNull()
  })
})
