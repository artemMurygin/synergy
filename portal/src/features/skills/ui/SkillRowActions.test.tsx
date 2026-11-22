import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useSessionStore } from '@/features/auth'
import type { Skill } from '@/lib/schemas'
import { json, queryWrapper, skillFixture, stubFetch } from '@/test/helpers'
import { SkillRowActions } from './SkillRowActions'

beforeEach(() => {
  useSessionStore.setState(useSessionStore.getInitialState())
  useSessionStore.getState().signIn('tok', { id: 'u1', login: 'dev', mustChangePassword: false, roles: ['developer'], fullName: 'dev', lastName: null, firstName: null, middleName: null, position: null, department: null })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function renderActions(skill: Partial<Skill>, size?: 'row' | 'card') {
  const Wrapper = queryWrapper()
  render(
    <Wrapper>
      <SkillRowActions skill={{ ...skillFixture, ...skill }} size={size} />
    </Wrapper>
  )
}

const more = () => screen.getByRole('button', { name: /ещё/i })

describe('SkillRowActions', () => {
  it('shows the next status as the main button and only "Архивировать" in the menu', async () => {
    renderActions({ status: 'planned', nextStatuses: ['in_dev'] })
    expect(screen.getByRole('button', { name: 'В разработку' })).toBeTruthy()
    await userEvent.click(more())
    expect(screen.getAllByRole('menuitem').map((i) => i.textContent)).toEqual(['Архивировать'])
  })

  it('for testing: "Запустить" is main, "На доработку" and "Архивировать" are in the menu with a separator', async () => {
    renderActions({ status: 'testing', nextStatuses: ['launched', 'rework'] })
    expect(screen.getByRole('button', { name: 'Запустить' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'На доработку' })).toBeNull()
    await userEvent.click(more())
    expect(screen.getAllByRole('menuitem').map((i) => i.textContent)).toEqual(['На доработку', 'Архивировать'])
    expect(screen.getByRole('separator')).toBeTruthy()
  })

  it('for launched without more than one next status the main button is "На доработку"', () => {
    renderActions({ status: 'launched', nextStatuses: ['rework'] })
    expect(screen.getByRole('button', { name: 'На доработку' })).toBeTruthy()
  })

  it('without next statuses only the menu is shown', async () => {
    renderActions({ status: 'launched', nextStatuses: [] })
    expect(screen.queryByRole('button', { name: /разработ|Запустить|тестирование|доработку/ })).toBeNull()
    await userEvent.click(more())
    expect(screen.getAllByRole('menuitem').map((i) => i.textContent)).toEqual(['Архивировать'])
  })

  it('the menu status item posts the transition', async () => {
    const { calls } = stubFetch(() => json({ ...skillFixture, status: 'rework' }))
    renderActions({ status: 'testing', nextStatuses: ['launched', 'rework'] })
    await userEvent.click(more())
    await userEvent.click(screen.getByRole('menuitem', { name: 'На доработку' }))
    expect(calls[0]).toMatchObject({ method: 'POST', path: '/portal/skills/s1/status', body: { status: 'rework' } })
  })

  it('"Архивировать" opens the confirmation and confirm posts the archive', async () => {
    const { calls } = stubFetch(() => json({ ...skillFixture, archivedAt: '2026-11-10T09:00:00.000Z' }))
    renderActions({})
    await userEvent.click(more())
    await userEvent.click(screen.getByRole('menuitem', { name: 'Архивировать' }))
    expect(screen.getByRole('alertdialog').textContent).toMatch(/Архивировать навык «Сводка встречи»\?/)
    await userEvent.click(screen.getByRole('button', { name: 'Архивировать' }))
    await vi.waitFor(() => expect(calls[0]).toMatchObject({ method: 'POST', path: '/portal/skills/s1/archive' }))
  })

  it('sizes the buttons: 36 px in a row, 40 px full width in a card', () => {
    renderActions({}, 'card')
    expect(screen.getByRole('button', { name: 'В разработку' }).className).toMatch(/h-10/)
    expect(screen.getByRole('button', { name: 'В разработку' }).className).toMatch(/flex-1/)
    cleanup()
    renderActions({}, 'row')
    expect(screen.getByRole('button', { name: 'В разработку' }).className).toMatch(/h-9/)
  })
})
