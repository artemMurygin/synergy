import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useSessionStore } from '@/features/auth'
import { agentFixture, createTestClient, json, page, queryWrapper, skillFixture, stubFetch, type FetchCall } from '@/test/helpers'
import { SkillsPage } from './SkillsPage'

beforeEach(() => {
  useSessionStore.setState(useSessionStore.getInitialState())
  useSessionStore.getState().signIn('tok', { id: 'u1', login: 'dev', mustChangePassword: false, roles: ['developer'], fullName: 'dev', lastName: null, firstName: null, middleName: null, position: null, department: null })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const planned = { ...skillFixture, id: 's1', name: 'Сводка встречи' }
const inDev = { ...skillFixture, id: 's2', name: 'Сверка актов', status: 'in_dev' as const }

function Loc() {
  const l = useLocation()
  return <output data-testid="loc">{l.pathname + l.search}</output>
}

function renderPage(entry = '/skills') {
  const Wrapper = queryWrapper(createTestClient())
  render(
    <Wrapper>
      <MemoryRouter initialEntries={[entry]}>
        <SkillsPage />
        <Loc />
      </MemoryRouter>
    </Wrapper>
  )
}

function api(extra: (c: FetchCall) => Response | undefined = () => undefined) {
  return stubFetch((c) => {
    if (c.path === '/portal/agents') return json([agentFixture])
    const custom = extra(c)
    if (custom) return custom
    if (c.path === '/portal/skills') {
      const status = new URLSearchParams(c.search).get('status')
      return json(page([planned, inDev].filter((s) => !status || s.status === status)))
    }
    return json({}, 404)
  })
}

describe('SkillsPage', () => {
  it('lists the skills', async () => {
    api()
    renderPage()
    expect(await screen.findByText('Сводка встречи')).toBeTruthy()
    expect(screen.getByText('Сверка актов')).toBeTruthy()
  })

  it('the "В разработке" filter shows only such skills', async () => {
    const { calls } = api()
    renderPage()
    await screen.findByText('Сводка встречи')
    await userEvent.click(within(screen.getByRole('group', { name: 'Статус навыка' })).getByRole('button', { name: /^В разработке/ }))
    await vi.waitFor(() => expect(screen.queryByText('Сводка встречи')).toBeNull())
    expect(screen.getByText('Сверка актов')).toBeTruthy()
    expect(calls.some((c) => c.search.includes('status=in_dev'))).toBe(true)
  })

  it('changes the status of a skill', async () => {
    let moved = false
    const { calls } = api((c) => {
      if (c.method === 'POST' && c.path === '/portal/skills/s1/status') {
        moved = true
        return json({ ...planned, status: 'in_dev' })
      }
      if (moved && c.path === '/portal/skills') return json(page([{ ...planned, status: 'in_dev' }]))
    })
    renderPage()
    const row = (await screen.findByText('Сводка встречи')).closest('tr') as HTMLElement
    await userEvent.click(within(row).getByRole('button', { name: 'В разработку' }))
    await vi.waitFor(() => expect(within(screen.getByText('Сводка встречи').closest('tr')!).getByText('В разработке')).toBeTruthy())
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ status: 'in_dev' })
  })

  it('a 409 shows the message and the actual state', async () => {
    let conflict = false
    api((c) => {
      if (c.method === 'POST') {
        conflict = true
        return json({ message: 'conflict' }, 409)
      }
      if (conflict && c.path === '/portal/skills') return json(page([{ ...planned, status: 'testing' }]))
    })
    renderPage()
    const row = (await screen.findByText('Сводка встречи')).closest('tr') as HTMLElement
    await userEvent.click(within(row).getByRole('button', { name: 'В разработку' }))
    expect(await screen.findByText(/Статус навыка уже изменён/)).toBeTruthy()
    await vi.waitFor(() => expect(within(screen.getByText('Сводка встречи').closest('tr')!).getByText('Тестируется')).toBeTruthy())
  })

  it('the product filter keeps a skill when one of the agent products is chosen', async () => {
    stubFetch((c) =>
      c.path === '/portal/agents'
        ? json([{ ...agentFixture, products: [...agentFixture.products, { id: 'p2', slug: 'telegram', name: 'Telegram-бот' }] }])
        : json(page([planned, inDev]))
    )
    renderPage()
    await screen.findByText('Сводка встречи')
    await vi.waitFor(() => expect(screen.getAllByText('Manager Helper, Telegram-бот').length).toBe(2))
    await userEvent.selectOptions(screen.getByLabelText('Продукт'), 'p2')
    expect(screen.getByText('Сводка встречи')).toBeTruthy()
    expect(screen.getByText('Сверка актов')).toBeTruthy()
  })

  it('archives a skill after confirmation and it disappears from the list', async () => {
    let archived = false
    const { calls } = api((c) => {
      if (c.method === 'POST' && c.path === '/portal/skills/s1/archive') {
        archived = true
        return json({ ...planned, archivedAt: '2026-11-10T09:00:00.000Z' })
      }
      if (archived && c.path === '/portal/skills') return json(page([inDev]))
    })
    renderPage()
    await screen.findByText('Сводка встречи')
    await userEvent.click(screen.getByRole('button', { name: 'Ещё действия с навыком «Сводка встречи»' }))
    await userEvent.click(screen.getByRole('menuitem', { name: 'Архивировать' }))
    await userEvent.click(screen.getByRole('button', { name: 'Архивировать' }))
    await vi.waitFor(() => expect(screen.queryByText('Сводка встречи')).toBeNull())
    expect(calls.some((c) => c.method === 'POST' && c.path === '/portal/skills/s1/archive')).toBe(true)
  })

  it('shows an error with a retry', async () => {
    stubFetch((c) => (c.path === '/portal/agents' ? json([agentFixture]) : json({ message: 'Сбой' }, 500)))
    renderPage()
    expect(await screen.findByRole('button', { name: 'Повторить' })).toBeTruthy()
  })

  describe('skill panel', () => {
    it('opens from the 2nd page with a filter and keeps both under the panel', async () => {
      const onPage2 = { ...skillFixture, id: 's9', name: 'Проверка договора', status: 'testing' as const }
      stubFetch((c) => {
        if (c.path === '/portal/agents') return json([agentFixture])
        if (c.path === '/portal/skills/s9') return json({ ...onPage2, nextStatuses: ['launched', 'rework'], requests: null })
        if (c.path === '/portal/skills') {
          const pageNo = Number(new URLSearchParams(c.search).get('page') ?? 0)
          return json({ items: pageNo === 1 ? [onPage2] : [{ ...onPage2, id: 's8', name: 'Первая страница' }], total: 21, limit: 20, page: pageNo })
        }
        return json({}, 404)
      })
      renderPage()
      await screen.findByText('Первая страница')
      await userEvent.click(within(screen.getByRole('group', { name: 'Статус навыка' })).getByRole('button', { name: /^Тестируется/ }))
      await userEvent.click(screen.getByRole('button', { name: /Вперёд|Далее/ }))
      await userEvent.click(await screen.findByRole('link', { name: 'Проверка договора' }))
      expect(await screen.findByRole('dialog')).toBeTruthy()
      expect(screen.getByTestId('loc').textContent).toBe('/skills?skill=s9')
      expect(within(screen.getByRole('group', { name: 'Статус навыка' })).getByRole('button', { name: /^Тестируется/ }).getAttribute('aria-pressed')).toBe('true')
      expect(screen.getByText('21–21 из 21')).toBeTruthy()
      expect(screen.getAllByText('Проверка договора').length).toBeGreaterThan(0)
    })
  })

  describe('view by agents', () => {
    const p2 = [{ id: 'p2', slug: 'telegram', name: 'Telegram-бот' }]
    const sk = (id: string, name: string, status: 'planned' | 'launched', products = skillFixture.products) => ({ ...skillFixture, id, name, status, products })
    const groups = [
      { agent: { id: 'a1', name: 'Ассистент' }, products: skillFixture.products, skills: [sk('s1', 'Сводка встречи', 'planned'), sk('s2', 'Сверка актов', 'launched')] },
      { agent: { id: 'a2', name: 'Секретарь' }, products: p2, skills: [sk('s3', 'Выгрузка в CRM', 'launched', p2)] }
    ]
    const byAgent = (extra: (c: FetchCall) => Response | undefined = () => undefined) =>
      stubFetch((c) => {
        const custom = extra(c)
        if (custom) return custom
        if (c.path === '/portal/skills/by-agent') return json({ groups, total: 3 })
        if (c.path === '/portal/agents') return json([agentFixture])
        if (c.path === '/portal/skills') return json(page([planned]))
        return json({}, 404)
      })

    it('the segmented control switches the view, puts it in the address and does not touch the skill param', async () => {
      const { calls } = byAgent()
      renderPage('/skills?skill=s1')
      await screen.findByText('Сводка встречи')
      expect(calls.some((c) => c.path === '/portal/skills/by-agent')).toBe(false)
      await userEvent.click(screen.getByRole('button', { name: 'По агентам' }))
      expect(await screen.findByRole('button', { name: /Секретарь/ })).toBeTruthy()
      expect(screen.getByTestId('loc').textContent).toBe('/skills?skill=s1&view=agents')
      expect(screen.queryByRole('navigation', { name: 'Страницы' })).toBeNull()
    })

    it('shows the groups of the whole set and the chips counts without useSkillCounts requests', async () => {
      const { calls } = byAgent()
      renderPage('/skills?view=agents')
      expect(await screen.findByRole('button', { name: /Ассистент/ })).toBeTruthy()
      const chips = within(screen.getByRole('group', { name: 'Статус навыка' }))
      expect(chips.getByRole('button', { name: 'Все · 3' })).toBeTruthy()
      expect(chips.getByRole('button', { name: 'Запущено · 2' })).toBeTruthy()
      expect(calls.some((c) => c.path === '/portal/skills')).toBe(false)
    })

    it('the "Запущено" filter hides groups without such skills and the product filter works over the whole set', async () => {
      byAgent()
      renderPage('/skills?view=agents')
      await screen.findByRole('button', { name: /Ассистент/ })
      await userEvent.click(within(screen.getByRole('group', { name: 'Статус навыка' })).getByRole('button', { name: /^Запущено/ }))
      expect(screen.queryByText('Сводка встречи')).toBeNull()
      expect(screen.getByText('Сверка актов')).toBeTruthy()
      await userEvent.selectOptions(screen.getByLabelText('Продукт'), 'p2')
      expect(screen.queryByRole('button', { name: /Ассистент/ })).toBeNull()
      expect(screen.getByText('Выгрузка в CRM')).toBeTruthy()
    })

    it('collapses a group by its header', async () => {
      byAgent()
      renderPage('/skills?view=agents')
      const header = await screen.findByRole('button', { name: /Ассистент/ })
      await userEvent.click(header)
      expect(screen.queryByText('Сводка встречи')).toBeNull()
      expect(screen.getByText('Выгрузка в CRM')).toBeTruthy()
      await userEvent.click(header)
      expect(screen.getByText('Сводка встречи')).toBeTruthy()
    })

    it('opens the address with view=agents and skill=<id> at once: groups and the panel', async () => {
      byAgent((c) => (c.path === '/portal/skills/s2' ? json({ ...groups[0]!.skills[1]!, nextStatuses: ['rework'], requests: null }) : undefined))
      renderPage('/skills?view=agents&skill=s2')
      expect(await screen.findByRole('button', { name: /Секретарь/ })).toBeTruthy()
      expect(await screen.findByRole('dialog')).toBeTruthy()
    })

    it('resets the page when the view changes', async () => {
      const { calls } = byAgent((c) => (c.path === '/portal/skills' ? json({ items: [planned], total: 21, limit: 20, page: Number(new URLSearchParams(c.search).get('page') ?? 0) }) : undefined))
      renderPage()
      await screen.findByText('Сводка встречи')
      await userEvent.click(screen.getByRole('button', { name: /Вперёд|Далее/ }))
      await vi.waitFor(() => expect(calls.some((c) => c.path === '/portal/skills' && c.search.includes('page=1'))).toBe(true))
      await userEvent.click(screen.getByRole('button', { name: 'По агентам' }))
      await screen.findByRole('button', { name: /Секретарь/ })
      calls.length = 0
      await userEvent.click(screen.getByRole('button', { name: 'По навыкам' }))
      await vi.waitFor(() => expect(calls.some((c) => c.path === '/portal/skills' && !c.search.includes('page=1'))).toBe(true))
      expect(calls.some((c) => c.path === '/portal/skills' && c.search.includes('page=1'))).toBe(false)
    })

    it('shows an error with a retry', async () => {
      stubFetch((c) => (c.path === '/portal/skills/by-agent' ? json({ message: 'Сбой' }, 500) : c.path === '/portal/agents' ? json([agentFixture]) : json(page([planned]))))
      renderPage('/skills?view=agents')
      expect(await screen.findByRole('button', { name: 'Повторить' })).toBeTruthy()
    })
  })
})
