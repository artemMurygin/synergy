import { act, cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter, useLocation, useNavigate } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useReportParams } from './use-report-params'

let hook: ReturnType<typeof useReportParams>
let nav: ReturnType<typeof useNavigate>

function Probe() {
  hook = useReportParams()
  nav = useNavigate()
  const location = useLocation()
  return <output data-testid="loc">{location.pathname + location.search}</output>
}

function mount(entry: string) {
  render(
    <MemoryRouter initialEntries={[entry]}>
      <Probe />
    </MemoryRouter>
  )
}
const loc = () => screen.getByTestId('loc').textContent ?? ''
const search = () => new URLSearchParams(loc().split('?')[1] ?? '')

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})
const narrow = () => vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }))

describe('useReportParams: reading', () => {
  it('defaults', () => {
    mount('/site-monitor/2026-11-26')
    expect(hook.params).toEqual({
      tab: 'changed',
      tags: [],
      substantive: false,
      section: null,
      q: '',
      reason: null,
      card: null
    })
  })

  it('reads every parameter', () => {
    mount('/site-monitor/2026-11-26?tab=removed&tags=a&tags=b&substantive=1&section=/about&q=цена&reason=http_404&card=c1')
    expect(hook.params).toEqual({
      tab: 'removed',
      tags: ['a', 'b'],
      substantive: true,
      section: '/about',
      q: 'цена',
      reason: 'http_404',
      card: 'c1'
    })
  })

  it('drops unknown values', () => {
    mount('/site-monitor?tab=bogus&substantive=yes&q=a&section=&card=')
    expect(hook.params.tab).toBe('changed')
    expect(hook.params.substantive).toBe(false)
    expect(hook.params.q).toBe('')
    expect(hook.params.section).toBeNull()
    expect(hook.params.card).toBeNull()
  })
})

describe('useReportParams: setParams', () => {
  it('replaces history, resets card, keeps other params', () => {
    mount('/site-monitor/2026-11-26?tab=changed&card=c1&section=/a')
    act(() => hook.setParams({ substantive: true }))
    expect(search().get('substantive')).toBe('1')
    expect(search().get('section')).toBe('/a')
    expect(search().has('card')).toBe(false)
    act(() => nav(-1))
    // replace: there is no earlier entry, location stays on the same page
    expect(loc()).toContain('/site-monitor/2026-11-26')
  })

  it('does not reset the card when the card itself is set', () => {
    mount('/site-monitor/2026-11-26')
    act(() => hook.setParams({ card: 'c9' }))
    expect(search().get('card')).toBe('c9')
  })

  it('does not write empty values, short q, default tab', () => {
    mount('/site-monitor/2026-11-26?tags=a&q=цена&section=/a&reason=x&substantive=1')
    act(() => hook.setParams({ tags: [], q: 'ц', section: null, reason: null, substantive: false }))
    expect(loc()).toBe('/site-monitor/2026-11-26')
  })

  it('writes tags repeatedly', () => {
    mount('/site-monitor/2026-11-26')
    act(() => hook.setParams({ tags: ['a', 'b'] }))
    expect(search().getAll('tags')).toEqual(['a', 'b'])
  })

  it('writes q of two or more characters', () => {
    mount('/site-monitor/2026-11-26')
    act(() => hook.setParams({ q: 'це' }))
    expect(search().get('q')).toBe('це')
  })
})

describe('useReportParams: setTab and resetFilters', () => {
  it('setTab pushes history and drops filters and card', () => {
    mount('/site-monitor/2026-11-26?tags=a&substantive=1&section=/a&q=цена&card=c1')
    act(() => hook.setTab('removed'))
    expect(loc()).toBe('/site-monitor/2026-11-26?tab=removed')
    act(() => nav(-1))
    expect(search().get('card')).toBe('c1')
  })

  it('setTab to the default tab writes no tab', () => {
    mount('/site-monitor/2026-11-26?tab=added&section=/a')
    act(() => hook.setTab('changed'))
    expect(loc()).toBe('/site-monitor/2026-11-26')
  })

  it('resetFilters keeps tab, drops filters and card', () => {
    mount('/site-monitor/2026-11-26?tab=removed&reason=http_404&section=/a&q=цена&card=c1')
    act(() => hook.resetFilters())
    expect(loc()).toBe('/site-monitor/2026-11-26?tab=removed')
  })
})

describe('useReportParams: card on a narrow screen', () => {
  it('opens the card with a new history entry, so the system Back returns to the list', () => {
    narrow()
    mount('/site-monitor/2026-11-26?q=цена')
    act(() => hook.setParams({ card: 'c7' }))
    expect(search().get('card')).toBe('c7')
    expect(search().get('q')).toBe('цена')
    act(() => void nav(-1))
    expect(search().get('card')).toBeNull()
    expect(search().get('q')).toBe('цена')
  })

  it('closeCard goes back when the card was opened from the list', () => {
    narrow()
    mount('/site-monitor/2026-11-26')
    act(() => hook.setParams({ card: 'c7' }))
    act(() => hook.closeCard())
    expect(search().get('card')).toBeNull()
    expect(hook.params.card).toBeNull()
  })

  it('closeCard on a direct link removes only card, keeping filters and day, by replace', () => {
    narrow()
    mount('/site-monitor/2026-11-26?card=c7&tags=a&substantive=1')
    act(() => hook.closeCard())
    expect(loc()).toContain('/site-monitor/2026-11-26')
    expect(search().get('card')).toBeNull()
    expect(search().get('tags')).toBe('a')
    expect(search().get('substantive')).toBe('1')
    act(() => void nav(-1))
    expect(loc()).toContain('/site-monitor/2026-11-26')
  })

  it('a direct link keeps the card with filters', () => {
    narrow()
    mount('/site-monitor/2026-11-26?card=c7&tags=a')
    expect(hook.params.card).toBe('c7')
    expect(hook.params.tags).toEqual(['a'])
  })

  it('on a wide screen opening the card replaces the entry', () => {
    mount('/site-monitor/2026-11-26')
    act(() => hook.setParams({ card: 'c7' }))
    expect(search().get('card')).toBe('c7')
    act(() => void nav(-1))
    expect(search().get('card')).toBe('c7')
  })
})
