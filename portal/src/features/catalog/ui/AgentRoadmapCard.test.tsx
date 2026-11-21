import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it } from 'vitest'
import { catalogFixture } from '../model/catalog.fixtures'
import { groupByAgent } from '../model/roadmap'
import { AgentRoadmapCard } from './AgentRoadmapCard'

afterEach(cleanup)

const href = (id: string) => `/roadmap?skill=${id}`

function setup(agentId: string, mutate?: (g: ReturnType<typeof groupByAgent>[number]) => void) {
  const group = groupByAgent(catalogFixture).find((g) => g.agent.id === agentId)!
  mutate?.(group)
  return render(
    <MemoryRouter>
      <AgentRoadmapCard group={group} skillHref={href} />
    </MemoryRouter>
  )
}

describe('AgentRoadmapCard', () => {
  it('shows name, products, agent status, progress and a summary of non-zero statuses', () => {
    setup('a-assistant')
    expect(screen.getByText('Ассистент')).toBeTruthy()
    expect(screen.getByText('Control Center, Telegram-бот')).toBeTruthy()
    expect(screen.getByText('Работает')).toBeTruthy()
    expect(screen.getByText('Запущено 1 из 2')).toBeTruthy()
    const bar = screen.getByRole('progressbar')
    expect(bar.getAttribute('aria-valuenow')).toBe('1')
    expect(bar.getAttribute('aria-valuemax')).toBe('2')
    expect(screen.getByText('Запланировано 1 · Запущено 1')).toBeTruthy()
  })

  it('toggles the skill list with aria-expanded and aria-controls, grouped by status', () => {
    setup('a-assistant')
    const toggle = screen.getByRole('button', { name: 'Показать навыки · 2' })
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByRole('link', { name: 'Сводка встречи' })).toBeNull()
    fireEvent.click(toggle)
    expect(toggle.textContent).toContain('Скрыть навыки')
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    const list = document.getElementById(toggle.getAttribute('aria-controls')!)!
    expect(within(list).getByText('Запланировано · 1')).toBeTruthy()
    expect(within(list).getByText('Запущено · 1')).toBeTruthy()
    const link = within(list).getByRole('link', { name: 'Сводка встречи' })
    expect(link.getAttribute('href')).toBe('/roadmap?skill=s1')
    fireEvent.click(toggle)
    expect(screen.queryByRole('link', { name: 'Сводка встречи' })).toBeNull()
  })

  it('has no progress and no button for an agent without skills', () => {
    setup('a-analyst', (g) => {
      g.total = 0
      g.launched = 0
      g.skillsByStatus.in_dev = []
    })
    expect(screen.getByText('Навыков пока нет')).toBeTruthy()
    expect(screen.queryByRole('button')).toBeNull()
    expect(screen.getByText('Запущено 0 из 0')).toBeTruthy()
  })
})
