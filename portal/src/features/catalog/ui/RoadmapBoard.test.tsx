import { cleanup, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it } from 'vitest'
import { catalogFixture } from '../model/catalog.fixtures'
import { groupByStatus } from '../model/roadmap'
import { AgentCard } from './AgentCard'
import { RoadmapBoard } from './RoadmapBoard'

afterEach(cleanup)

const href = (id: string) => `/roadmap?skill=${id}`

describe('RoadmapBoard', () => {
  it('renders a group per status with a count and empty placeholders', () => {
    render(
      <MemoryRouter>
        <RoadmapBoard groups={groupByStatus(catalogFixture)} skillHref={href} />
      </MemoryRouter>
    )
    expect(screen.getAllByRole('region')).toHaveLength(5)
    const launched = screen.getByRole('region', { name: 'Запущено' })
    expect(within(launched).getByText('1')).toBeTruthy()
    expect(within(screen.getByRole('region', { name: 'Тестируется' })).getByText('Здесь пока пусто')).toBeTruthy()
  })

  it('links a card to skillHref and shows the agent as text', () => {
    render(
      <MemoryRouter>
        <RoadmapBoard groups={groupByStatus(catalogFixture)} skillHref={href} />
      </MemoryRouter>
    )
    const link = screen.getByRole('link', { name: /Сводка встречи/ })
    expect(link.getAttribute('href')).toBe('/roadmap?skill=s1')
    expect(within(link).getByText('Ассистент')).toBeTruthy()
  })
})

describe('AgentCard skillHref', () => {
  const agent = catalogFixture.products[0]!.agents[0]!
  it('renders skill names as links when skillHref is given', () => {
    render(
      <MemoryRouter>
        <AgentCard agent={agent} skillHref={href} />
      </MemoryRouter>
    )
    expect(screen.getByRole('link', { name: /Сводка встречи/ }).getAttribute('href')).toBe('/roadmap?skill=s1')
  })

  it('keeps skills as plain text without skillHref', () => {
    render(
      <MemoryRouter>
        <AgentCard agent={agent} />
      </MemoryRouter>
    )
    expect(screen.queryByRole('link')).toBeNull()
    expect(screen.getByText('Сводка встречи')).toBeTruthy()
  })
})
