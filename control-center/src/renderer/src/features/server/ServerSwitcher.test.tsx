import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import { createWrapper } from '../auth/auth-test-utils'
import { ServerSwitcher } from './ServerSwitcher'
import { installServerBridgeMock } from './server-test-utils'

afterEach(cleanup)

function mount(url = 'http://localhost:3000', isDefault = false) {
  const mock = installServerBridgeMock(url, isDefault)
  const Wrapper = createWrapper()
  render(<Wrapper><ServerSwitcher /></Wrapper>)
  return mock
}

async function openDialog() {
  const user = userEvent.setup()
  await user.click(await screen.findByRole('button', { name: 'Изменить' }))
  return user
}

describe('ServerSwitcher', () => {
  it('shows the current address without the scheme', async () => {
    mount('http://localhost:3000')
    expect(await screen.findByText('Сервер: localhost:3000')).toBeTruthy()
  })

  it('opens the dialog with the current address in the field', async () => {
    mount('http://localhost:3000')
    await openDialog()
    expect((screen.getByLabelText('Адрес сервера') as HTMLInputElement).value).toBe('http://localhost:3000')
    expect(screen.getByText(/При смене сервера нужно войти заново/)).toBeTruthy()
  })

  it('closes the dialog after a successful save and sends the typed address', async () => {
    const mock = mount()
    mock.changeServer.mockResolvedValue({ ok: true, url: 'http://10.0.0.5', changed: true })
    const user = await openDialog()
    const input = screen.getByLabelText('Адрес сервера')
    await user.clear(input)
    await user.type(input, 'http://10.0.0.5')
    await user.click(screen.getByRole('button', { name: 'Сохранить' }))
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull() })
    expect(mock.changeServer).toHaveBeenCalledWith('http://10.0.0.5')
  })

  it('keeps the dialog open and shows the error text on failure', async () => {
    const mock = mount()
    mock.changeServer.mockResolvedValue({ ok: false, code: 'SERVER_ERROR', status: 503 })
    const user = await openDialog()
    await user.click(screen.getByRole('button', { name: 'Сохранить' }))
    expect(await screen.findByText('Сервер ответил ошибкой 503')).toBeTruthy()
    expect(screen.getByRole('dialog')).toBeTruthy()
  })

  it('"По умолчанию" calls reset and closes the dialog', async () => {
    const mock = mount()
    mock.resetServer.mockResolvedValue({ ok: true, url: 'https://api-kd-ai-agents.synergy.ru', changed: true })
    const user = await openDialog()
    await user.click(screen.getByRole('button', { name: 'По умолчанию' }))
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull() })
    expect(mock.resetServer).toHaveBeenCalled()
    expect(mock.changeServer).not.toHaveBeenCalled()
  })

  it('"Отмена" closes the dialog without changes', async () => {
    const mock = mount()
    const user = await openDialog()
    await user.click(screen.getByRole('button', { name: 'Отмена' }))
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull() })
    expect(mock.changeServer).not.toHaveBeenCalled()
    expect(mock.resetServer).not.toHaveBeenCalled()
  })

  it('resets the field and the error when reopened', async () => {
    const mock = mount('http://localhost:3000')
    mock.changeServer.mockResolvedValue({ ok: false, code: 'UNREACHABLE' })
    const user = await openDialog()
    const input = screen.getByLabelText('Адрес сервера')
    await user.clear(input)
    await user.type(input, 'http://bad')
    await user.click(screen.getByRole('button', { name: 'Сохранить' }))
    expect(await screen.findByText('Не удалось подключиться к серверу')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Отмена' }))
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull() })
    await user.click(screen.getByRole('button', { name: 'Изменить' }))
    expect((screen.getByLabelText('Адрес сервера') as HTMLInputElement).value).toBe('http://localhost:3000')
    expect(screen.queryByText('Не удалось подключиться к серверу')).toBeNull()
  })
})
