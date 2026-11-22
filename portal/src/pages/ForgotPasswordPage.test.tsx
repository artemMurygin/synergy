import { act, cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useSessionStore } from '@/features/auth'
import { createTestClient, json, queryWrapper, stubFetch } from '@/test/helpers'
import { ForgotPasswordPage } from './ForgotPasswordPage'

beforeEach(() => {
  useSessionStore.getState().signOut()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function renderPage(state?: unknown) {
  const Wrapper = queryWrapper(createTestClient())
  return render(
    <Wrapper>
      <MemoryRouter initialEntries={[{ pathname: '/forgot-password', state }]}>
        <Routes>
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route path="/login" element={<p>login-page</p>} />
          <Route path="/requests" element={<p>requests-page</p>} />
        </Routes>
      </MemoryRouter>
    </Wrapper>
  )
}

const submit = (name = 'Отправить запрос') => screen.getByRole('button', { name })
const accepted = () => json({ status: 'accepted' }, 202)

describe('ForgotPasswordPage', () => {
  it('prefills the login passed from the sign-in screen', () => {
    renderPage({ login: 'ivanov' })
    expect((screen.getByLabelText('Логин') as HTMLInputElement).value).toBe('ivanov')
    expect(screen.getByRole('heading', { name: 'Восстановление пароля' })).toBeTruthy()
  })

  it('does not send an empty login and marks the field', async () => {
    const { calls } = stubFetch(accepted)
    renderPage()
    await userEvent.click(submit())
    expect(calls).toHaveLength(0)
    expect(screen.getByText('Введите логин')).toBeTruthy()
  })

  it('does not send a comment of 501 characters; the counter and the message turn on', async () => {
    const { calls } = stubFetch(accepted)
    renderPage({ login: 'ivanov' })
    fireInput(screen.getByLabelText(/Комментарий для администратора/), 'x'.repeat(501))
    expect(screen.getByText('501 / 500').className).toContain('text-brand-red')
    await userEvent.click(submit())
    expect(calls).toHaveLength(0)
    expect(screen.getAllByText('Сократите комментарий до 500 символов').length).toBeGreaterThan(0)
  })

  it('counts 500 characters after trimming: a padded comment of 500 is sent trimmed', async () => {
    const { calls } = stubFetch(accepted)
    renderPage({ login: 'ivanov' })
    fireInput(screen.getByLabelText(/Комментарий для администратора/), `   ${'x'.repeat(500)}  \n`)
    expect(screen.getByText('500 / 500').className).not.toContain('text-brand-red')
    await userEvent.click(submit())
    expect(await screen.findByRole('heading', { name: 'Запрос отправлен' })).toBeTruthy()
    expect(calls[0]?.body).toEqual({ login: 'ivanov', comment: 'x'.repeat(500) })
  })

  it('shows the counter of the comment', async () => {
    renderPage()
    expect(screen.getByText('0 / 500')).toBeTruthy()
    await userEvent.type(screen.getByLabelText(/Комментарий для администратора/), 'abc')
    expect(screen.getByText('3 / 500')).toBeTruthy()
  })

  it('disables the form while sending', async () => {
    stubFetch(() => new Promise<Response>(() => undefined) as unknown as Response)
    renderPage({ login: 'ivanov' })
    await userEvent.click(submit())
    const button = screen.getByRole('button', { name: 'Отправляем…' }) as HTMLButtonElement
    expect(button.disabled).toBe(true)
    expect((screen.getByLabelText('Логин') as HTMLInputElement).disabled).toBe(true)
  })

  it('shows the same "Запрос отправлен" text on 202 and sends login and comment', async () => {
    const { calls } = stubFetch(accepted)
    renderPage({ login: 'nobody' })
    await userEvent.type(screen.getByLabelText(/Комментарий для администратора/), ' позвоните ')
    await userEvent.click(submit())
    expect(await screen.findByRole('heading', { name: 'Запрос отправлен' })).toBeTruthy()
    expect(screen.getByText(/Если такой логин есть, администратор получит запрос/)).toBeTruthy()
    expect(calls[0]).toMatchObject({ method: 'POST', path: '/auth/password-reset-requests', body: { login: 'nobody', comment: 'позвоните' } })
    await userEvent.click(screen.getByRole('link', { name: 'Вернуться ко входу' }))
    expect(screen.getByText('login-page')).toBeTruthy()
  })

  it('429 with Retry-After 270: notice, disabled "Отправить через 4:30", unlocks after 270 seconds', async () => {
    stubFetch(() => new Response(JSON.stringify({ message: 'slow down' }), { status: 429, headers: { 'Content-Type': 'application/json', 'Retry-After': '270' } }))
    renderPage({ login: 'ivanov' })
    vi.useFakeTimers({ shouldAdvanceTime: true })
    await userEvent.setup({ advanceTimers: vi.advanceTimersByTime }).click(submit())
    expect(await screen.findByText('Слишком много запросов')).toBeTruthy()
    expect(screen.getByText(/Повторить можно через 4 мин 30 с/)).toBeTruthy()
    const locked = screen.getByRole('button', { name: 'Отправить через 4:30' }) as HTMLButtonElement
    expect(locked.disabled).toBe(true)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(269_000)
    })
    expect((screen.getByRole('button', { name: /Отправить через/ }) as HTMLButtonElement).disabled).toBe(true)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_000)
    })
    expect((screen.getByRole('button', { name: 'Отправить запрос' }) as HTMLButtonElement).disabled).toBe(false)
    expect(screen.queryByText('Слишком много запросов')).toBeNull()
    expect(screen.queryByText(/Повторить можно через/)).toBeNull()
  })

  it('429 without Retry-After counts 60 seconds', async () => {
    stubFetch(() => json({ message: 'slow down' }, 429))
    renderPage({ login: 'ivanov' })
    await userEvent.click(submit())
    expect(await screen.findByRole('button', { name: 'Отправить через 1:00' })).toBeTruthy()
  })

  it('when the server is unreachable keeps the data and "Повторить" sends the same request', async () => {
    let fail = true
    const { calls } = stubFetch(() => {
      if (fail) throw new TypeError('network')
      return accepted()
    })
    renderPage({ login: 'ivanov' })
    await userEvent.type(screen.getByLabelText(/Комментарий для администратора/), 'мой номер 1')
    await userEvent.click(submit())
    expect(await screen.findByText('Не удалось отправить запрос')).toBeTruthy()
    expect((screen.getByLabelText('Логин') as HTMLInputElement).value).toBe('ivanov')
    expect((screen.getByLabelText(/Комментарий для администратора/) as HTMLTextAreaElement).value).toBe('мой номер 1')
    fail = false
    await userEvent.click(screen.getByRole('button', { name: 'Повторить' }))
    expect(await screen.findByRole('heading', { name: 'Запрос отправлен' })).toBeTruthy()
    expect(calls).toHaveLength(2)
    expect(calls[1]?.body).toEqual(calls[0]?.body)
  })

  it('a 5xx is shown as "server unavailable" with "Повторить"', async () => {
    stubFetch(() => json({ message: 'boom' }, 503))
    renderPage({ login: 'ivanov' })
    await userEvent.click(submit())
    expect(await screen.findByText('Не удалось отправить запрос')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Повторить' })).toBeTruthy()
  })

  it('a 400 about the comment marks the comment field, not the server', async () => {
    stubFetch(() => json({ message: '✖ Comment is longer than 500 characters after trimming\n  → at comment', error: 'Bad Request' }, 400))
    renderPage({ login: 'ivanov' })
    await userEvent.type(screen.getByLabelText(/Комментарий для администратора/), 'позвоните')
    await userEvent.click(submit())
    expect(await screen.findByText('Сократите комментарий до 500 символов')).toBeTruthy()
    expect(screen.queryByText('Не удалось отправить запрос')).toBeNull()
    expect(screen.getByRole('button', { name: 'Отправить запрос' })).toBeTruthy()
    expect(screen.getByLabelText(/Комментарий для администратора/).getAttribute('aria-invalid')).toBe('true')
  })

  it('a 400 about the login marks the login field', async () => {
    stubFetch(() => json({ message: '✖ Too big: expected string to have <=64 characters\n  → at login', error: 'Bad Request' }, 400))
    renderPage({ login: 'a'.repeat(65) })
    await userEvent.click(submit())
    expect(await screen.findByText('Проверьте логин: не длиннее 64 символов')).toBeTruthy()
    expect(screen.queryByText('Не удалось отправить запрос')).toBeNull()
  })

  it('a 400 without a known field shows the general refusal', async () => {
    stubFetch(() => json({ message: 'Invalid body', error: 'Bad Request' }, 400))
    renderPage({ login: 'ivanov' })
    await userEvent.click(submit())
    expect(await screen.findByText('Запрос не принят')).toBeTruthy()
    expect(screen.queryByText('Не удалось отправить запрос')).toBeNull()
    expect(screen.getByRole('button', { name: 'Отправить запрос' })).toBeTruthy()
  })

  it('redirects a signed-in user', () => {
    useSessionStore.getState().signIn('t', { id: 'u1', login: 'ivan', mustChangePassword: false, roles: [], fullName: 'ivan', lastName: null, firstName: null, middleName: null, position: null, department: null })
    renderPage()
    expect(screen.getByText('requests-page')).toBeTruthy()
  })
})

function fireInput(el: HTMLElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!
  act(() => {
    setter.call(el, value)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
