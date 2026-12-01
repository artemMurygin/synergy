import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { reportOverviewFixture } from '../model/site-monitor.fixtures'
import { ReportTabs } from './ReportTabs'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const stubNarrow = () =>
  vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }))

const overview = (reliability = 7) =>
  reportOverviewFixture({ tabs: { changed: { pages: 446, cards: 300 }, added: 26, removed: 0, reliability } })

describe('ReportTabs', () => {
  it('shows four tabs with counts and no page-data tab', () => {
    render(<ReportTabs overview={overview()} tab="changed" onTab={() => {}} />)
    const tabs = screen.getAllByRole('tab')
    expect(tabs.map((t) => t.textContent)).toEqual(['Изменённые446', 'Новые26', 'Удалённые0', 'Надёжность7'])
    expect(screen.queryByText('Данные страницы')).toBeNull()
    expect(screen.getByRole('tab', { name: /Изменённые/ }).getAttribute('aria-selected')).toBe('true')
  })

  it('reliability gets warning tone only when count > 0', () => {
    const { unmount } = render(<ReportTabs overview={overview(7)} tab="changed" onTab={() => {}} />)
    expect(screen.getByText('7').getAttribute('data-tone')).toBe('warning')
    unmount()
    render(<ReportTabs overview={overview(0)} tab="changed" onTab={() => {}} />)
    expect(screen.getByRole('tab', { name: /Надёжность/ }).querySelector('[data-tone]')?.getAttribute('data-tone')).toBe('default')
  })

  it('calls onTab with the tab value', async () => {
    const onTab = vi.fn()
    render(<ReportTabs overview={overview()} tab="changed" onTab={onTab} />)
    await userEvent.click(screen.getByRole('tab', { name: /Новые/ }))
    expect(onTab).toHaveBeenCalledWith('added')
  })

  it('on a narrow screen shows pills with the number in the label, keeping the reliability warning', () => {
    stubNarrow()
    Element.prototype.scrollIntoView = vi.fn()
    render(<ReportTabs overview={overview(7)} tab="added" onTab={() => {}} />)
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Изменённые 446', 'Новые 26', 'Удалённые 0', 'Надёжность 7'])
    expect(screen.getByRole('tab', { name: 'Новые 26' }).getAttribute('aria-selected')).toBe('true')
    expect(screen.getByRole('tab', { name: 'Надёжность 7' }).getAttribute('data-tone')).toBe('warning')
  })
})
