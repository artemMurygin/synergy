import { cleanup, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it } from 'vitest'
import { catalogFixture } from '../model/catalog.fixtures'
import { groupByAgent } from '../model/roadmap'
import { AgentLanesBoard } from './AgentLanesBoard'

afterEach(cleanup)

const href = (id: string) => `/roadmap?skill=${id}`

function setup(groups = groupByAgent(catalogFixture)) {
  render(
    <MemoryRouter>
      <AgentLanesBoard groups={groups} skillHref={href} />
    </MemoryRouter>
  )
  return { lanes: screen.getByTestId('agent-lanes'), cards: screen.getByTestId('agent-cards') }
}

describe('AgentLanesBoard', () => {
  it('wraps the board in a container query and has a shared head row with the five statuses and counts', () => {
    const { lanes } = setup()
    expect(lanes.parentElement?.className).toContain('@container')
    const head = within(lanes).getByTestId('lane-head')
    for (const label of ['Запланировано', 'В разработке', 'Тестируется', 'Доработка', 'Запущено']) {
      expect(within(head).getByText(label)).toBeTruthy()
    }
    expect(within(head).getByText('АГЕНТ')).toBeTruthy()
  })

  it('renders a lane per agent with the name linked to the agent page, products, status and progress', () => {
    const { lanes } = setup()
    const lane = within(lanes).getByRole('region', { name: 'Ассистент' })
    expect(within(lane).getByRole('link', { name: 'Ассистент' }).getAttribute('href')).toBe('/catalog/agents/a-assistant')
    expect(within(lane).getByText('Control Center, Telegram-бот')).toBeTruthy()
    expect(within(lane).getByText('Работает')).toBeTruthy()
    const bar = within(lane).getByRole('progressbar')
    expect(bar.getAttribute('aria-valuenow')).toBe('1')
    expect(bar.getAttribute('aria-valuemax')).toBe('2')
    expect(within(lane).getByText('Запущено 1 из 2')).toBeTruthy()
  })

  it('puts skills into status cells as links to skillHref with the full name', () => {
    const { lanes } = setup()
    const lane = within(lanes).getByRole('region', { name: 'Ассистент' })
    const link = within(lane).getByRole('link', { name: 'Сводка встречи' })
    expect(link.getAttribute('href')).toBe('/roadmap?skill=s1')
    expect(link.closest('[data-status]')?.getAttribute('data-status')).toBe('launched')
  })

  it('shows "Навыков пока нет" and "Запущено 0 из 0" for an agent without skills', () => {
    const base = groupByAgent(catalogFixture)[0]!
    const empty = { ...base, agent: { id: 'a-e', name: 'Пустой' }, total: 0, launched: 0, skillsByStatus: { planned: [], in_dev: [], testing: [], rework: [], launched: [] } }
    const { lanes } = setup([empty])
    const lane = within(lanes).getByRole('region', { name: 'Пустой' })
    expect(within(lane).getByText('Навыков пока нет')).toBeTruthy()
    expect(within(lane).getByText('Запущено 0 из 0')).toBeTruthy()
    expect(within(lane).queryByRole('link', { name: /^(?!Пустой)/ })).toBeNull()
  })

  it('renders the agent cards list for narrow containers', () => {
    const { cards } = setup()
    expect(within(cards).getAllByRole('button', { name: /Показать навыки/ })).toHaveLength(2)
  })
})
