import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ConnectionBanner } from './ConnectionBanner'
import { NoAccess } from './NoAccess'
import { ReportState } from './ReportState'

afterEach(cleanup)

const wrap = (ui: React.ReactNode) => render(<MemoryRouter>{ui}</MemoryRouter>)
const FORBIDDEN = /127\.0\.0\.1|report\.html|npm run|node /

describe('ReportState', () => {
  it('loading shows skeleton with busy status', () => {
    wrap(<ReportState kind="loading" />)
    expect(screen.getByRole('status').getAttribute('aria-busy')).toBe('true')
  })

  it('not-found names the date and links to the latest report', () => {
    wrap(<ReportState kind="not-found" date="2026-11-27" latestDate="2026-11-26" />)
    expect(screen.getByText('Отчёт за 27 ноября 2026 ещё не сформирован')).toBeTruthy()
    expect(screen.getByRole('link', { name: /последн/i }).getAttribute('href')).toBe('/site-monitor/2026-11-26')
  })

  it('no-runs', () => {
    wrap(<ReportState kind="no-runs" />)
    expect(screen.getByText('Отчётов пока нет')).toBeTruthy()
  })

  it('error offers retry', async () => {
    const onRetry = vi.fn()
    wrap(<ReportState kind="error" onRetry={onRetry} />)
    expect(screen.getByText('Не удалось загрузить отчёт')).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Повторить' }))
    expect(onRetry).toHaveBeenCalled()
  })

  it('empty shows the tab and date', () => {
    wrap(<ReportState kind="empty" date="2026-11-26" title="Удалённых страниц нет" />)
    expect(screen.getByText('Удалённых страниц нет')).toBeTruthy()
    expect(screen.getByText(/26 ноября 2026/)).toBeTruthy()
  })

  it('filtered lists filters and resets them', async () => {
    const onReset = vi.fn()
    wrap(<ReportState kind="filtered" filters={['Метки: «исправление ссылок»', 'Раздел: /school']} onReset={onReset} />)
    expect(screen.getByText('Под выбранные фильтры ничего не попало')).toBeTruthy()
    expect(screen.getByText(/Метки: «исправление ссылок»/)).toBeTruthy()
    expect(screen.getByText(/Раздел: \/school/)).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Сбросить фильтры' }))
    expect(onReset).toHaveBeenCalled()
  })

  it('texts of all kinds avoid developer wording', () => {
    for (const kind of ['loading', 'not-found', 'no-runs', 'error', 'empty', 'filtered'] as const) {
      const { container, unmount } = wrap(<ReportState kind={kind} date="2026-11-26" />)
      expect(container.textContent).not.toMatch(FORBIDDEN)
      unmount()
    }
  })
})

describe('ConnectionBanner', () => {
  it('shows load time and retries', async () => {
    const onRetry = vi.fn()
    render(<ConnectionBanner loadedAt={new Date(2026, 10, 26, 14, 52)} onRetry={onRetry} />)
    expect(screen.getByText(/Показан отчёт, загруженный в 14:52/)).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Повторить' }))
    expect(onRetry).toHaveBeenCalled()
  })
})

describe('NoAccess', () => {
  it('explains that the administrator grants access', () => {
    const { container } = render(<NoAccess />)
    expect(screen.getByText('Нет доступа к отчётам монитора сайта')).toBeTruthy()
    expect(screen.getByText(/администратор/i)).toBeTruthy()
    expect(container.textContent).not.toMatch(FORBIDDEN)
  })
})
