import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createTestClient, json, queryWrapper, stubFetch } from '@/test/helpers'
import { managerRoleFixture } from '../model/roles.fixtures'
import { DeleteRoleAction } from './DeleteRoleAction'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const role = { ...managerRoleFixture, id: 'r-1', name: 'Аналитик', employeeCount: 0 }

function setup(handler: Parameters<typeof stubFetch>[0]) {
  const api = stubFetch(handler)
  const onDeleted = vi.fn()
  const Wrapper = queryWrapper(createTestClient())
  render(
    <Wrapper>
      <DeleteRoleAction role={role} onDeleted={onDeleted} />
    </Wrapper>
  )
  return { ...api, onDeleted }
}

const open = () => userEvent.click(screen.getByRole('button', { name: 'Удалить роль' }))

describe('DeleteRoleAction', () => {
  it('asks first: alertdialog with the role name, focus on "Отмена", nothing sent', async () => {
    const { calls } = setup(() => new Response(null, { status: 204 }))
    await open()
    const dialog = screen.getByRole('alertdialog', { name: 'Удалить роль «Аналитик»?' })
    expect(dialog.textContent).toContain('Удалить можно только роль, которая никому не назначена')
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Отмена' }))
    expect(calls).toHaveLength(0)
  })

  it('closes on "Отмена" without a request', async () => {
    const { calls } = setup(() => new Response(null, { status: 204 }))
    await open()
    await userEvent.click(screen.getByRole('button', { name: 'Отмена' }))
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(calls).toHaveLength(0)
  })

  it('shows "Удаляем…" while DELETE runs, then reports success', async () => {
    let release: (r: Response) => void = () => undefined
    const { calls, onDeleted } = setup(() => new Promise<Response>((resolve) => (release = resolve)))
    await open()
    await userEvent.click(screen.getByRole('button', { name: 'Удалить' }))
    const busy = (await screen.findByRole('button', { name: 'Удаляем…' })) as HTMLButtonElement
    expect(busy.disabled).toBe(true)
    expect(calls[0]).toMatchObject({ method: 'DELETE', path: '/admin/roles/r-1' })
    release(new Response(null, { status: 204 }))
    await waitFor(() => expect(onDeleted).toHaveBeenCalledTimes(1))
    expect(screen.queryByRole('alertdialog')).toBeNull()
  })

  it('ROLE_IN_USE shows the number of assignments and leaves only "Закрыть"', async () => {
    const { onDeleted } = setup(() => json({ code: 'ROLE_IN_USE', message: 'Роль назначена: 8' }, 409))
    await open()
    await userEvent.click(screen.getByRole('button', { name: 'Удалить' }))
    expect(await screen.findByText('Роль назначена 8 сотрудникам — снимите её у них')).toBeTruthy()
    expect(screen.getByText(/Откройте их карточки в разделе «Сотрудники»/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Удалить' })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Закрыть' }))
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(onDeleted).not.toHaveBeenCalled()
  })

  it('another failure keeps the dialog and the button', async () => {
    setup(() => json({ code: 'ROLE_SYSTEM_PROTECTED', message: 'x' }, 409))
    await open()
    await userEvent.click(screen.getByRole('button', { name: 'Удалить' }))
    expect(await screen.findByText('Системную роль нельзя изменить или удалить')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Удалить' })).toBeTruthy()
  })
})
