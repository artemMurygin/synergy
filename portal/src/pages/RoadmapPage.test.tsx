import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Link, MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useSessionStore } from '@/features/auth'
import { catalogFixture } from '@/features/catalog/model/catalog.fixtures'
import { createTestClient, json, queryWrapper, skillFixture, stubFetch, type FetchCall } from '@/test/helpers'
import { RoadmapPage } from './RoadmapPage'

beforeEach(() => {
  useSessionStore.setState(useSessionStore.getInitialState())
  useSessionStore.getState().signIn('tok', { id: 'u1', login: 'ivan', mustChangePassword: false, roles: [], fullName: 'ivan', lastName: null, firstName: null, middleName: null, position: null, department: null })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function Loc() {
  const l = useLocation()
  return <output data-testid="loc">{l.pathname + l.search}</output>
}

const detail = { ...skillFixture, id: 's1', name: 'Сводка встречи', status: 'launched' as const, nextStatuses: [], requests: null }
const withDetail = (call: FetchCall) => (call.path === '/portal/skills/s1' ? json(detail) : json(catalogFixture))
const loc = () => screen.getByTestId('loc').textContent

function renderPage(entry = '/roadmap') {
  const Wrapper = queryWrapper(createTestClient())
  render(
    <Wrapper>
      <MemoryRouter initialEntries={[entry]}>
        <Loc />
        <Routes>
          <Route path="/roadmap" element={<RoadmapPage />} />
          <Route path="/catalog/agents/:id" element={<Link to="/roadmap">agent card</Link>} />
        </Routes>
      </MemoryRouter>
    </Wrapper>
  )
}

const group = (name: string) => screen.getByRole('region', { name })

describe('RoadmapPage', () => {
  it('shows the loading state, then five groups in the given order', async () => {
    stubFetch(() => json(catalogFixture))
    renderPage()
    expect(screen.getByText('Загружаем роадмап…')).toBeTruthy()
    await screen.findByRole('region', { name: 'Запланировано' })
    const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)
    expect(headings).toEqual(['Запланировано', 'В разработке', 'Тестируется', 'Доработка', 'Запущено'])
  })

  it('shows a skill once with name, agent and all products of the agent, linking to the agent card', async () => {
    stubFetch(() => json(catalogFixture))
    renderPage()
    await screen.findByRole('region', { name: 'Запущено' })
    const links = screen.getAllByRole('link', { name: /Сводка встречи/ })
    expect(links).toHaveLength(1)
    const link = within(group('Запущено')).getByRole('link', { name: /Сводка встречи/ })
    expect(link.getAttribute('href')).toBe('/roadmap?skill=s1')
    expect(within(link).getByText('Ассистент')).toBeTruthy()
    expect(within(link).getByText('Control Center, Telegram-бот')).toBeTruthy()
  })

  it('opens the skill panel from a skill and keeps the product filter', async () => {
    stubFetch(withDetail)
    renderPage()
    await screen.findByRole('region', { name: 'Запущено' })
    const filter = screen.getByRole('group', { name: 'Продукт' })
    await userEvent.click(within(filter).getByRole('button', { name: 'Telegram-бот' }))
    await userEvent.click(screen.getByRole('link', { name: /Сводка встречи/ }))
    expect(loc()).toBe('/roadmap?skill=s1')
    expect(await screen.findByRole('dialog', { name: 'Сводка встречи' })).toBeTruthy()
    expect(within(screen.getByRole('group', { name: 'Продукт' })).getByRole('button', { name: 'Telegram-бот' }).getAttribute('aria-pressed')).toBe('true')
  })

  it('goes to the agent card from the panel', async () => {
    stubFetch(withDetail)
    renderPage('/roadmap?skill=s1')
    const dialog = await screen.findByRole('dialog', { name: 'Сводка встречи' })
    await userEvent.click(within(dialog).getByRole('link', { name: /Ассистент/ }))
    expect(await screen.findByText('agent card')).toBeTruthy()
  })

  it('shows "По навыкам" by default and switches to the agent lanes with ?view=agents, keeping the filter', async () => {
    stubFetch(() => json(catalogFixture))
    renderPage()
    await screen.findByRole('region', { name: 'Запущено' })
    const sw = screen.getByRole('group', { name: 'Вид роадмапа' })
    expect(within(sw).getByRole('button', { name: 'По навыкам' }).getAttribute('aria-pressed')).toBe('true')
    await userEvent.click(within(screen.getByRole('group', { name: 'Продукт' })).getByRole('button', { name: 'Telegram-бот' }))
    await userEvent.click(within(sw).getByRole('button', { name: 'По агентам' }))
    expect(loc()).toBe('/roadmap?view=agents')
    expect(screen.getByTestId('agent-lanes')).toBeTruthy()
    expect(screen.queryByRole('region', { name: 'Запущено' })).toBeNull()
    expect(screen.queryByText('Аналитик звонков')).toBeNull()
    expect(within(screen.getByTestId('agent-lanes')).getByRole('link', { name: 'Ассистент' })).toBeTruthy()
    await userEvent.click(within(sw).getByRole('button', { name: 'По навыкам' }))
    expect(loc()).toBe('/roadmap')
    expect(await screen.findByRole('region', { name: 'Запущено' })).toBeTruthy()
  })

  it('opens /roadmap?view=agents&skill=s1 with the lanes and the panel', async () => {
    stubFetch(withDetail)
    renderPage('/roadmap?view=agents&skill=s1')
    expect(await screen.findByRole('dialog', { name: 'Сводка встречи' })).toBeTruthy()
    expect(await screen.findByTestId('agent-lanes')).toBeTruthy()
  })

  it('a skill in the lanes opens the panel and keeps view=agents', async () => {
    stubFetch(withDetail)
    renderPage('/roadmap?view=agents')
    const lanes = await screen.findByTestId('agent-lanes')
    await userEvent.click(within(lanes).getByRole('link', { name: /Сводка встречи/ }))
    expect(loc()).toBe('/roadmap?view=agents&skill=s1')
    expect(await screen.findByRole('dialog', { name: 'Сводка встречи' })).toBeTruthy()
  })

  it('shows an empty group', async () => {
    stubFetch(() => json(catalogFixture))
    renderPage()
    await screen.findByRole('region', { name: 'Доработка' })
    expect(within(group('Доработка')).getByText('Здесь пока пусто')).toBeTruthy()
    expect(within(group('Доработка')).getByText('0')).toBeTruthy()
  })

  it('filters by product without a new request', async () => {
    const { fn } = stubFetch(() => json(catalogFixture))
    renderPage()
    await screen.findByRole('region', { name: 'Запущено' })
    const calls = fn.mock.calls.length
    const filter = screen.getByRole('group', { name: 'Продукт' })
    expect(within(filter).getByRole('button', { name: 'Все продукты' }).getAttribute('aria-pressed')).toBe('true')
    await userEvent.click(within(filter).getByRole('button', { name: 'Telegram-бот' }))
    expect(within(filter).getByRole('button', { name: 'Telegram-бот' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.queryByRole('link', { name: /Разбор звонка/ })).toBeNull()
    expect(within(group('Запущено')).getByRole('link', { name: /Сводка встречи/ })).toBeTruthy()
    expect(within(group('В разработке')).getByText('Здесь пока пусто')).toBeTruthy()
    expect(fn.mock.calls.length).toBe(calls)
  })

  it('has a select filter for narrow screens that drives the same filter', async () => {
    stubFetch(() => json(catalogFixture))
    renderPage()
    await screen.findByRole('region', { name: 'Запущено' })
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Продукт' }), 'p-web')
    expect(screen.queryAllByRole('link')).toHaveLength(0)
    expect(within(group('Запущено')).getByText('Здесь пока пусто')).toBeTruthy()
  })

  it('has no horizontal scroll container', async () => {
    stubFetch(() => json(catalogFixture))
    renderPage()
    const board = (await screen.findByRole('region', { name: 'Запущено' })).parentElement as HTMLElement
    expect(board.className).toContain('grid-cols-1')
    expect(board.className).not.toMatch(/overflow-x/)
  })

  it('shows an error with a retry that reloads the roadmap', async () => {
    let fail = true
    const { fn } = stubFetch(() => (fail ? json({ message: 'Сбой' }, 500) : json(catalogFixture)))
    renderPage()
    await screen.findByText('Не удалось загрузить роадмап')
    fail = false
    await userEvent.click(screen.getByRole('button', { name: 'Повторить' }))
    expect(await screen.findByRole('region', { name: 'Запланировано' })).toBeTruthy()
    expect(fn.mock.calls.length).toBeGreaterThanOrEqual(2)
  })
})
