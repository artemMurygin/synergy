import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { ServerAddressDialog } from './ServerAddressDialog'

type Props = Parameters<typeof ServerAddressDialog>[0]

function setup(props: Partial<Props> = {}) {
  const handlers = { onChange: vi.fn(), onSubmit: vi.fn(), onReset: vi.fn(), onOpenChange: vi.fn() }
  render(
    <ServerAddressDialog
      open
      value="https://test.ru"
      defaultUrl="https://api-kd-ai-agents.synergy.ru"
      pending={false}
      {...handlers}
      {...props}
    />,
  )
  return handlers
}

describe('ServerAddressDialog', () => {
  it('renders title, description, labelled field, hint and buttons', () => {
    setup()
    expect(screen.getByRole('dialog', { name: 'Сервер' })).toBeTruthy()
    expect(screen.getByText(/Адрес бэкенда/)).toBeTruthy()
    expect(screen.getByLabelText('Адрес сервера')).toHaveProperty('value', 'https://test.ru')
    expect(screen.getByText('При смене сервера нужно войти заново. По умолчанию — api-kd-ai-agents.synergy.ru')).toBeTruthy()
    for (const name of ['По умолчанию', 'Отмена', 'Сохранить']) expect(screen.getByRole('button', { name })).toBeTruthy()
  })

  it('reports typing through onChange', async () => {
    const { onChange } = setup({ value: '' })
    await userEvent.type(screen.getByLabelText('Адрес сервера'), 'h')
    expect(onChange).toHaveBeenCalledWith('h')
  })

  it('submits on "Сохранить" and on Enter', async () => {
    const { onSubmit } = setup()
    await userEvent.click(screen.getByRole('button', { name: 'Сохранить' }))
    expect(onSubmit).toHaveBeenCalledTimes(1)
    await userEvent.type(screen.getByLabelText('Адрес сервера'), '{Enter}')
    expect(onSubmit).toHaveBeenCalledTimes(2)
  })

  it('"По умолчанию" calls onReset, "Отмена" closes', async () => {
    const { onReset, onOpenChange } = setup()
    await userEvent.click(screen.getByRole('button', { name: 'По умолчанию' }))
    expect(onReset).toHaveBeenCalledTimes(1)
    await userEvent.click(screen.getByRole('button', { name: 'Отмена' }))
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it('shows the error alert and marks the field invalid', () => {
    setup({ error: 'Не удалось подключиться к серверу' })
    expect(screen.getByRole('alert').textContent).toContain('Не удалось подключиться к серверу')
    expect(screen.getByLabelText('Адрес сервера').getAttribute('aria-invalid')).toBe('true')
  })

  it('has no alert and a valid field without error', () => {
    setup()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByLabelText('Адрес сервера').getAttribute('aria-invalid')).toBeNull()
  })

  it('pending: "Проверяем…", field and buttons disabled', () => {
    setup({ pending: true })
    expect(screen.getByLabelText('Адрес сервера')).toHaveProperty('disabled', true)
    expect(screen.getByRole('button', { name: 'Проверяем…' })).toHaveProperty('disabled', true)
    expect(screen.getByRole('button', { name: 'По умолчанию' })).toHaveProperty('disabled', true)
    expect(screen.getByRole('button', { name: 'Отмена' })).toHaveProperty('disabled', true)
  })
})
