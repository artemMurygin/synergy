import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { UpdateAvailableDialog } from './UpdateAvailableDialog'

function setup(open = true) {
  const onAccept = vi.fn()
  const onPostpone = vi.fn()
  render(
    <UpdateAvailableDialog
      open={open}
      version="0.1.7"
      currentVersion="0.1.6"
      onAccept={onAccept}
      onPostpone={onPostpone}
    />,
  )
  return { onAccept, onPostpone }
}

describe('UpdateAvailableDialog', () => {
  it('shows title, versions and the restart explanation', () => {
    setup()
    expect(screen.getByRole('dialog', { name: 'Доступно обновление' })).toBeTruthy()
    expect(screen.getByText(/Вышла версия 0\.1\.7\. У вас 0\.1\.6\./)).toBeTruthy()
    expect(screen.getByText(/перезапустится/)).toBeTruthy()
    expect(screen.getByText(/«Позже»/)).toBeTruthy()
  })

  it('renders nothing when closed', () => {
    setup(false)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('calls onAccept on "Обновить"', async () => {
    const { onAccept, onPostpone } = setup()
    await userEvent.click(screen.getByRole('button', { name: 'Обновить' }))
    expect(onAccept).toHaveBeenCalledTimes(1)
    expect(onPostpone).not.toHaveBeenCalled()
  })

  it('calls onPostpone on "Позже"', async () => {
    const { onAccept, onPostpone } = setup()
    await userEvent.click(screen.getByRole('button', { name: 'Позже' }))
    expect(onPostpone).toHaveBeenCalledTimes(1)
    expect(onAccept).not.toHaveBeenCalled()
  })

  it('calls onPostpone on Escape', async () => {
    const { onAccept, onPostpone } = setup()
    await userEvent.keyboard('{Escape}')
    expect(onPostpone).toHaveBeenCalledTimes(1)
    expect(onAccept).not.toHaveBeenCalled()
  })

  it('calls onPostpone on the close cross', async () => {
    const { onPostpone } = setup()
    await userEvent.click(screen.getByRole('button', { name: 'Закрыть' }))
    expect(onPostpone).toHaveBeenCalledTimes(1)
  })
})
