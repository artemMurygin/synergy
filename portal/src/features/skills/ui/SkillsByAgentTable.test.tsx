import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useSessionStore } from '@/features/auth'
import type { SkillAgentGroup } from '@/lib/schemas'
import { json, queryWrapper, skillFixture, stubFetch } from '@/test/helpers'
import { SkillsByAgentTable } from './SkillsByAgentTable'

beforeEach(() => {
  stubFetch(() => json([]))
  useSessionStore.setState(useSessionStore.getInitialState())
  useSessionStore.getState().signIn('tok', { id: 'u1', login: 'dev', mustChangePassword: false, roles: ['developer'], fullName: 'dev', lastName: null, firstName: null, middleName: null, position: null, department: null })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const sk = (id: string, name: string, status: 'planned' | 'launched' | 'testing') => ({ ...skillFixture, id, name, status })
const products = [{ id: 'p1', slug: 'cc', name: 'Control Center' }]
const allGroups: SkillAgentGroup[] = [
  { agent: { id: 'a1', name: 'Ассистент' }, products, skills: [sk('s1', 'Черновик', 'planned'), sk('s2', 'Сверка', 'launched'), sk('s3', 'Протокол', 'launched')] },
  { agent: { id: 'a2', name: 'Секретарь' }, products, skills: [sk('s4', 'Выгрузка', 'testing')] }
]
const filtered: SkillAgentGroup[] = [{ ...allGroups[0]!, skills: [allGroups[0]!.skills[1]!, allGroups[0]!.skills[2]!] }]

const Wrapper = queryWrapper()
function renderTable(groups = allGroups, all = allGroups) {
  return render(
    <MemoryRouter>
      <Wrapper>
        <SkillsByAgentTable groups={groups} allGroups={all} skillHref={(id) => `/skills?skill=${id}`} />
      </Wrapper>
    </MemoryRouter>
  )
}

describe('SkillsByAgentTable', () => {
  it('shows counts of all agent skills in the header even when the list is filtered', () => {
    renderTable(filtered)
    const header = screen.getByRole('button', { name: /Ассистент/ })
    expect(within(header).getByText('Запланировано · 1')).toBeTruthy()
    expect(within(header).getByText('Запущено · 2')).toBeTruthy()
    expect(within(header).queryByText(/Тестируется/)).toBeNull()
    expect(header.textContent).toContain('3 навыка')
  })

  it('collapses a group to its header and keeps the state per agent', async () => {
    const view = renderTable()
    const header = screen.getByRole('button', { name: /Ассистент/ })
    expect(header.getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByText('Черновик')).toBeTruthy()
    await userEvent.click(header)
    expect(header.getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByText('Черновик')).toBeNull()
    expect(screen.getByText('Выгрузка')).toBeTruthy()
    view.rerender(
      <MemoryRouter>
        <Wrapper>
          <SkillsByAgentTable groups={filtered} allGroups={allGroups} skillHref={(id) => `/skills?skill=${id}`} />
        </Wrapper>
      </MemoryRouter>
    )
    expect(screen.queryByText('Сверка')).toBeNull()
  })

  it('links skill names to the panel', () => {
    renderTable()
    expect(screen.getByRole('link', { name: 'Сверка' }).getAttribute('href')).toBe('/skills?skill=s2')
  })
})
