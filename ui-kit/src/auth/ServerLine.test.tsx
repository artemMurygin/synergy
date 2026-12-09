import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { ServerLine } from './ServerLine'

describe('ServerLine', () => {
  it('shows the address without the scheme', () => {
    render(<ServerLine serverUrl="https://api-kd-ai-agents.synergy.ru" onChangeServer={vi.fn()} />)
    expect(screen.getByText('Сервер: api-kd-ai-agents.synergy.ru')).toBeTruthy()
  })

  it('keeps port and strips http scheme', () => {
    render(<ServerLine serverUrl="http://localhost:3001" onChangeServer={vi.fn()} />)
    expect(screen.getByText('Сервер: localhost:3001')).toBeTruthy()
  })

  it('calls onChangeServer on "Изменить"', async () => {
    const onChangeServer = vi.fn()
    render(<ServerLine serverUrl="https://a.ru" onChangeServer={onChangeServer} />)
    await userEvent.click(screen.getByRole('button', { name: 'Изменить' }))
    expect(onChangeServer).toHaveBeenCalledTimes(1)
  })
})
