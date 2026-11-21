import { cleanup, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useSessionStore } from '@/features/auth'
import type { Skill } from '@/lib/schemas'
import { queryWrapper, skillFixture } from '@/test/helpers'
import { SkillCard } from './SkillCard'

beforeEach(() => {
  useSessionStore.setState(useSessionStore.getInitialState())
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function renderCard(skill: Partial<Skill> = {}, props: Partial<React.ComponentProps<typeof SkillCard>> = {}) {
  const Wrapper = queryWrapper()
  render(
    <MemoryRouter>
      <Wrapper>
        <SkillCard skill={{ ...skillFixture, ...skill }} skillHref={(id) => `/skills?skill=${id}`} {...props} />
      </Wrapper>
    </MemoryRouter>
  )
}

describe('SkillCard', () => {
  it('shows the name as a link to the panel, the status badge, agent and products', () => {
    renderCard()
    const link = screen.getByRole('link', { name: 'Сводка встречи' })
    expect(link.getAttribute('href')).toBe('/skills?skill=s1')
    expect(screen.getByText('Запланировано')).toBeTruthy()
    expect(screen.getByText('Ассистент · Manager Helper')).toBeTruthy()
  })

  it('hides the agent in the meta when hideAgent is set', () => {
    renderCard({}, { hideAgent: true })
    expect(screen.queryByText(/Ассистент/)).toBeNull()
    expect(screen.getByText('Manager Helper')).toBeTruthy()
  })

  it.each([
    [1, '1 заявка'],
    [2, '2 заявки'],
    [5, '5 заявок'],
    [11, '11 заявок'],
    [21, '21 заявка']
  ])('declines the requests count %i', (count, text) => {
    renderCard({ requestsCount: count })
    expect(screen.getByText(text)).toBeTruthy()
  })

  it('shows the change date and the row actions in the card size', () => {
    renderCard()
    expect(screen.getByText('· с 02.11.2026')).toBeTruthy()
    const main = screen.getByRole('button', { name: 'В разработку' })
    expect(main.className).toMatch(/h-10/)
    expect(within(main.parentElement as HTMLElement).getByRole('button', { name: /Ещё действия/ })).toBeTruthy()
  })

  it('has a top line except for the first card', () => {
    renderCard()
    const card = screen.getByRole('link', { name: 'Сводка встречи' }).closest('article') as HTMLElement
    expect(card.className).toMatch(/border-t/)
    expect(card.className).toMatch(/first:border-t-0/)
  })
})
