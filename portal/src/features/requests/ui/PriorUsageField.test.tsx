import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PriorUsageField } from './PriorUsageField'

afterEach(cleanup)

type Value = '' | 'yes' | 'no'

function Harness({ initial = '' as Value, initialDetails = '', errors = {}, spy = vi.fn() }) {
  const [state, setState] = useState({ value: initial, details: initialDetails })
  return (
    <PriorUsageField
      value={state.value}
      details={state.details}
      errors={errors}
      onChange={(next) => {
        setState(next)
        spy(next)
      }}
    />
  )
}

describe('PriorUsageField', () => {
  it('asks the question and starts with nothing chosen and no details', () => {
    render(<Harness />)
    expect(screen.getByText('Пользовались ли раньше похожим решением или было ли оно уже где-то реализовано?')).toBeTruthy()
    expect((screen.getByLabelText('Да') as HTMLInputElement).checked).toBe(false)
    expect((screen.getByLabelText('Нет') as HTMLInputElement).checked).toBe(false)
    expect(screen.queryByLabelText('Где и что')).toBeNull()
  })

  it('shows "Где и что" with its hint only after «Да»', async () => {
    render(<Harness />)
    await userEvent.setup().click(screen.getByLabelText('Да'))
    expect(screen.getByLabelText('Где и что')).toBeTruthy()
    expect(screen.getByText('где видели и что оно умело')).toBeTruthy()
  })

  it('clears the details when «Нет» is chosen', async () => {
    const spy = vi.fn()
    render(<Harness initial="yes" initialDetails="Бот в Битрикс" spy={spy} />)
    await userEvent.setup().click(screen.getByLabelText('Нет'))
    expect(spy).toHaveBeenLastCalledWith({ value: 'no', details: '' })
    expect(screen.queryByLabelText('Где и что')).toBeNull()
  })

  it('reports typed details together with the answer', async () => {
    const spy = vi.fn()
    render(<Harness initial="yes" spy={spy} />)
    await userEvent.setup().type(screen.getByLabelText('Где и что'), 'a')
    expect(spy).toHaveBeenLastCalledWith({ value: 'yes', details: 'a' })
  })

  it('shows the errors', () => {
    render(<Harness errors={{ priorUsage: 'Выберите «Да» или «Нет»' }} />)
    expect(screen.getByText('Выберите «Да» или «Нет»')).toBeTruthy()
  })
})
