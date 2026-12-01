import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as api from '../model/site-monitor.api'
import { runsPageFixture } from '../model/site-monitor.fixtures'
import type { RunSummary } from '../model/site-monitor.schema'
import { ReportHeader } from './ReportHeader'
import { DayPicker } from './DayPicker'
import { reportOverviewFixture } from '../model/site-monitor.fixtures'

vi.mock('../model/site-monitor.api')

afterEach(cleanup)
beforeEach(() => vi.resetAllMocks())

const run = (date: string): RunSummary => ({ ...runsPageFixture().items[0]!, date })

function setup(date: string, onSelect = vi.fn()) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <DayPicker date={date} onSelect={onSelect} />
    </QueryClientProvider>
  )
  return { onSelect }
}

describe('DayPicker', () => {
  it('previous / next go to neighbouring published days', async () => {
    vi.mocked(api.getRuns).mockResolvedValue({ items: [run('2026-11-26'), run('2026-11-24'), run('2026-11-20')], nextBefore: null })
    const { onSelect } = setup('2026-11-24')
    const prev = await screen.findByRole('button', { name: 'Предыдущий день' })
    await waitFor(() => expect((prev as HTMLButtonElement).disabled).toBe(false))
    await userEvent.click(prev)
    expect(onSelect).toHaveBeenLastCalledWith('2026-11-20')
    await userEvent.click(screen.getByRole('button', { name: 'Следующий день' }))
    expect(onSelect).toHaveBeenLastCalledWith('2026-11-26')
  })

  it('buttons are disabled at the edges', async () => {
    vi.mocked(api.getRuns).mockResolvedValue({ items: [run('2026-11-26'), run('2026-11-24')], nextBefore: null })
    setup('2026-11-26')
    const next = await screen.findByRole('button', { name: 'Следующий день' })
    expect((next as HTMLButtonElement).disabled).toBe(true)
    await waitFor(() => expect((screen.getByRole('button', { name: 'Предыдущий день' }) as HTMLButtonElement).disabled).toBe(false))
    cleanup()
    setup('2026-11-24')
    await waitFor(() => expect((screen.getByRole('button', { name: 'Предыдущий день' }) as HTMLButtonElement).disabled).toBe(true))
  })

  it('opens the list, selects a day and loads earlier days', async () => {
    vi.mocked(api.getRuns)
      .mockResolvedValueOnce({ items: [run('2026-11-26'), run('2026-11-24')], nextBefore: '2026-11-24' })
      .mockResolvedValueOnce({ items: [run('2026-11-20')], nextBefore: null })
    const { onSelect } = setup('2026-11-26')
    await userEvent.click(await screen.findByRole('button', { name: /26 ноября 2026/ }))
    await userEvent.click(await screen.findByRole('button', { name: 'Показать более ранние' }))
    await userEvent.click(await screen.findByRole('option', { name: /20 ноября 2026/ }))
    expect(onSelect).toHaveBeenCalledWith('2026-11-20')
    expect(api.getRuns).toHaveBeenLastCalledWith({ before: '2026-11-24' })
  })
})

describe('ReportHeader', () => {
  it('shows summary, comparison date and the dayPicker slot', () => {
    render(<ReportHeader overview={reportOverviewFixture()} slots={{ dayPicker: <div>picker-slot</div> }} />)
    expect(screen.getByText(/13 346 страниц проверено/)).toBeTruthy()
    expect(screen.getByText(/сравнение со снимком 24 ноября/)).toBeTruthy()
    expect(screen.getByText('picker-slot')).toBeTruthy()
  })

  it('without a slot shows the date as text', () => {
    render(<ReportHeader overview={reportOverviewFixture()} />)
    expect(screen.getByText('26 ноября 2026')).toBeTruthy()
  })
})
