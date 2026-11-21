import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useSessionStore } from '@/features/auth'
import { json, queryWrapper, requestFixture, stubFetch } from '@/test/helpers'
import { RequestForm } from './RequestForm'

const uploadFile = vi.hoisted(() => vi.fn())
vi.mock('../model/requests.api', async (importActual) => ({
  ...(await importActual<typeof import('../model/requests.api')>()),
  uploadFile
}))

beforeEach(() => {
  uploadFile.mockReset()
  useSessionStore.setState(useSessionStore.getInitialState())
  useSessionStore.getState().signIn('tok', { id: 'u1', login: 'ivan', mustChangePassword: false, roles: [], fullName: 'ivan', lastName: null, firstName: null, middleName: null, position: null, department: null })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function renderForm(onSubmitted = vi.fn()) {
  const Wrapper = queryWrapper()
  render(
    <Wrapper>
      <RequestForm onSubmitted={onSubmitted} />
    </Wrapper>
  )
  return onSubmitted
}

async function fill(user: ReturnType<typeof userEvent.setup>, overrides: Partial<Record<string, string>> = {}) {
  const v = { title: 'Сверка актов', currentProcess: 'Сверяю вручную', count: '5', minutes: '20', people: '3', ...overrides }
  await user.type(screen.getByLabelText('Название'), v.title)
  await user.type(screen.getByLabelText('Как сейчас'), v.currentProcess)
  await user.type(screen.getByLabelText('Как хотелось бы'), 'Само')
  await user.type(screen.getByLabelText('Источники данных'), '1С')
  await user.type(screen.getByLabelText('Выгода для компании'), 'Меньше ошибок')
  await user.click(screen.getByLabelText('Нет'))
  await user.type(screen.getByLabelText('Сколько раз'), v.count)
  await user.type(screen.getByLabelText('Минут за один раз'), v.minutes)
  await user.type(screen.getByLabelText('Сколько человек так делают'), v.people)
}

describe('RequestForm', () => {
  it('has labelled fields and the three periods', () => {
    renderForm()
    for (const label of ['Название', 'Как сейчас', 'Сколько раз', 'Минут за один раз', 'Сколько человек так делают']) {
      expect(screen.getByLabelText(label)).toBeTruthy()
    }
    for (const label of ['в день', 'в неделю', 'в месяц']) expect(screen.getByLabelText(label)).toBeTruthy()
  })

  it('does not submit invalid data and shows errors at the fields', async () => {
    const { fn } = stubFetch(() => json(requestFixture, 201))
    const onSubmitted = renderForm()
    const user = userEvent.setup()
    await fill(user, { title: ' ', minutes: '0' })
    await user.click(screen.getByRole('button', { name: 'Отправить идею' }))
    const title = screen.getByLabelText('Название')
    expect(title.getAttribute('aria-invalid')).toBe('true')
    expect(title.getAttribute('aria-describedby')).toBeTruthy()
    expect(screen.getByLabelText('Минут за один раз').getAttribute('aria-invalid')).toBe('true')
    expect(screen.getByLabelText('Сколько раз').getAttribute('aria-invalid')).toBeNull()
    expect(fn).not.toHaveBeenCalled()
    expect(onSubmitted).not.toHaveBeenCalled()
  })

  it('submits the body and reports the created request', async () => {
    const { calls } = stubFetch(() => json(requestFixture, 201))
    const onSubmitted = renderForm()
    const user = userEvent.setup()
    await fill(user)
    await user.click(screen.getByLabelText('в месяц'))
    await user.click(screen.getByRole('button', { name: 'Отправить идею' }))
    await vi.waitFor(() => expect(onSubmitted).toHaveBeenCalledTimes(1))
    expect(calls[0]?.body).toEqual({
      title: 'Сверка актов',
      currentProcess: 'Сверяю вручную',
      desiredOutcome: 'Само',
      dataSources: '1С',
      companyBenefit: 'Меньше ошибок',
      priorUsage: { used: false },
      attachmentFileIds: [],
      frequency: { count: 5, period: 'month' },
      minutesPerRun: 20,
      peopleCount: 3
    })
  })

  it('keeps the typed values and shows the message when the server fails', async () => {
    stubFetch(() => json({ message: 'Что-то сломалось' }, 500))
    const onSubmitted = renderForm()
    const user = userEvent.setup()
    await fill(user)
    await user.click(screen.getByRole('button', { name: 'Отправить идею' }))
    expect((await screen.findByRole('alert')).textContent).toMatch(/Что-то сломалось/)
    expect((screen.getByLabelText('Название') as HTMLInputElement).value).toBe('Сверка актов')
    expect((screen.getByLabelText('Минут за один раз') as HTMLInputElement).value).toBe('20')
    expect(onSubmitted).not.toHaveBeenCalled()
  })

  it('can be filled and submitted with the keyboard only', async () => {
    const { calls } = stubFetch(() => json(requestFixture, 201))
    const onSubmitted = renderForm()
    const user = userEvent.setup()
    await user.tab()
    expect(document.activeElement).toBe(screen.getByLabelText('Название'))
    await user.keyboard('Акты')
    await user.tab()
    await user.keyboard('Описание')
    await user.tab()
    await user.keyboard('Результат')
    await user.tab()
    await user.keyboard('1С')
    await user.tab()
    await user.keyboard('2')
    await user.tab()
    expect(document.activeElement?.getAttribute('type')).toBe('radio')
    await user.tab()
    await user.keyboard('10')
    await user.tab()
    await user.keyboard('4')
    await user.tab()
    await user.keyboard('Выгода')
    await user.tab()
    await user.keyboard('{ArrowRight}')
    await user.tab()
    expect(document.activeElement?.getAttribute('type')).toBe('file')
    await user.tab()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Отправить идею' }))
    await user.keyboard('{Enter}')
    await vi.waitFor(() => expect(onSubmitted).toHaveBeenCalled())
    expect(calls[0]?.body).toMatchObject({ title: 'Акты', minutesPerRun: 10, peopleCount: 4 })
  })

  async function attach(user: ReturnType<typeof userEvent.setup>, name = 'экран-1С.png') {
    const input = document.querySelector('input[type="file"]') as HTMLInputElement
    await user.upload(input, new File(['x'], name, { type: 'image/png' }))
  }

  it('lists the fields in the order of the questionnaire', () => {
    renderForm()
    const labels = ['Название', 'Как сейчас', 'Как хотелось бы', 'Источники данных', 'Как часто', 'Минут за один раз', 'Выгода для компании']
    const positions = labels.map((l) => (screen.getByText(l).compareDocumentPosition(screen.getByText('Вложения')) & Node.DOCUMENT_POSITION_FOLLOWING ? 1 : 0))
    expect(positions.every((p) => p === 1)).toBe(true)
    expect(screen.getByText(/Сэкономленные часы считаем сами/)).toBeTruthy()
    expect(screen.getByPlaceholderText(/Например: агент сам сверяет акты/)).toBeTruthy()
  })

  it('sends uploadedFileIds as attachmentFileIds', async () => {
    uploadFile.mockResolvedValue({ id: 'file-1', name: 'экран-1С.png', mediaType: 'image/png', kind: 'image', sizeBytes: 1 })
    const { calls } = stubFetch(() => json(requestFixture, 201))
    const onSubmitted = renderForm()
    const user = userEvent.setup()
    await fill(user)
    await attach(user)
    await screen.findByText('Загружен')
    await user.click(screen.getByRole('button', { name: 'Отправить идею' }))
    await vi.waitFor(() => expect(onSubmitted).toHaveBeenCalledTimes(1))
    expect(calls[0]?.body).toMatchObject({ attachmentFileIds: ['file-1'], priorUsage: { used: false } })
    expect(screen.queryByText('экран-1С.png')).toBeNull()
  })

  it('keeps the submit button disabled while a file is uploading', async () => {
    uploadFile.mockReturnValue(new Promise(() => undefined))
    renderForm()
    const user = userEvent.setup()
    await attach(user)
    expect((screen.getByRole('button', { name: 'Отправить идею' }) as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getByText('Дождитесь загрузки файлов — потом можно отправить')).toBeTruthy()
  })

  it('does not send the details after switching to «Нет»', async () => {
    const { calls } = stubFetch(() => json(requestFixture, 201))
    const onSubmitted = renderForm()
    const user = userEvent.setup()
    await fill(user)
    await user.click(screen.getByLabelText('Да'))
    await user.type(screen.getByLabelText('Где и что'), 'Бот')
    await user.click(screen.getByLabelText('Нет'))
    await user.click(screen.getByRole('button', { name: 'Отправить идею' }))
    await vi.waitFor(() => expect(onSubmitted).toHaveBeenCalled())
    expect((calls[0]?.body as { priorUsage: unknown }).priorUsage).toEqual({ used: false })
  })

  it('shows the summary and the errors at the fields when the form is empty', async () => {
    const { fn } = stubFetch(() => json(requestFixture, 201))
    renderForm()
    await userEvent.setup().click(screen.getByRole('button', { name: 'Отправить идею' }))
    expect(screen.getByText(/Проверьте \d+ полей/)).toBeTruthy()
    expect(screen.getByLabelText('Название').getAttribute('aria-invalid')).toBe('true')
    expect(screen.getByText('Выберите «Да» или «Нет»')).toBeTruthy()
    expect(fn).not.toHaveBeenCalled()
  })

  it('marks the file when the server answers 409 and keeps the form and the other files', async () => {
    uploadFile
      .mockResolvedValueOnce({ id: 'file-1', name: 'a.png', mediaType: 'image/png', kind: 'image', sizeBytes: 1 })
      .mockResolvedValueOnce({ id: '22222222-2222-4222-8222-222222222222', name: 'b.png', mediaType: 'image/png', kind: 'image', sizeBytes: 1 })
    stubFetch(() => json({ message: 'Attachment file 22222222-2222-4222-8222-222222222222 is already in use', code: 'PORTAL_ATTACHMENT_IN_USE' }, 409))
    const onSubmitted = renderForm()
    const user = userEvent.setup()
    await fill(user)
    await attach(user, 'a.png')
    await attach(user, 'b.png')
    await vi.waitFor(() => expect(screen.getAllByText('Загружен')).toHaveLength(2))
    await user.click(screen.getByRole('button', { name: 'Отправить идею' }))
    expect(await screen.findByText('Файл уже прикреплён к другой заявке. Уберите его и загрузите заново')).toBeTruthy()
    expect(screen.getByText('Заявка не отправлена: один файл уже прикреплён к другой заявке')).toBeTruthy()
    expect(screen.getAllByText('Загружен')).toHaveLength(1)
    expect((screen.getByLabelText('Название') as HTMLInputElement).value).toBe('Сверка актов')
    expect(onSubmitted).not.toHaveBeenCalled()
  })

  it('shows the common banner and keeps files after a server error', async () => {
    uploadFile.mockResolvedValue({ id: 'file-1', name: 'a.png', mediaType: 'image/png', kind: 'image', sizeBytes: 1 })
    stubFetch(() => json({ message: 'Что-то сломалось' }, 500))
    renderForm()
    const user = userEvent.setup()
    await fill(user)
    await attach(user, 'a.png')
    await screen.findByText('Загружен')
    await user.click(screen.getByRole('button', { name: 'Отправить идею' }))
    expect(await screen.findByText('Не удалось отправить идею')).toBeTruthy()
    expect(screen.getByText('Загружен')).toBeTruthy()
  })
})
