import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { reportOverviewFixture } from '../model/site-monitor.fixtures'
import { ChangeFilters, enabledTagList, toggleTagFilter } from './ChangeFilters'

const overview = reportOverviewFixture({
  tags: [
    { tag: 'новый контент', cards: 46 },
    { tag: 'удалён контент', cards: 10 },
    { tag: 'изменён текст', cards: 20 },
    { tag: 'исправление ссылок', cards: 5 },
    { tag: 'техническое', cards: 63 }
  ],
  sections: [
    { section: '/about/price', changedCards: 3, added: 0, removed: 0 },
    { section: '/programs/mba', changedCards: 4, added: 0, removed: 0 }
  ]
})

const empty = { tags: [] as string[], substantive: false, section: null as string | null, q: '' }

function setup(params: Partial<typeof empty> = {}, counts = { shown: 5, total: 12 }) {
  const onChange = vi.fn()
  const onReset = vi.fn()
  const view = render(
    <ChangeFilters
      tags={overview.tags}
      sections={overview.sections}
      params={{ ...empty, ...params }}
      shown={counts.shown}
      total={counts.total}
      onChange={onChange}
      onReset={onReset}
    />
  )
  return { onChange, onReset, ...view }
}

beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

const type = (el: HTMLElement, value: string) => fireEvent.change(el, { target: { value } })

describe('ChangeFilters: tag chips', () => {
  it('shows five chips with counts, all pressed when no tag filter is set', () => {
    setup()
    const chips = screen.getAllByRole('button', { pressed: true })
    expect(chips).toHaveLength(5)
    expect(screen.getByRole('button', { name: /новый контент\s+46/ })).toBeTruthy()
    expect(screen.getByRole('button', { name: /техническое\s+63/ })).toBeTruthy()
  })

  it('turning one chip off keeps the others enabled (multi-select)', () => {
    const { onChange } = setup()
    fireEvent.click(screen.getByRole('button', { name: /техническое/ }))
    expect(onChange).toHaveBeenCalledWith({
      tags: ['новый контент', 'удалён контент', 'изменён текст', 'исправление ссылок'],
      substantive: false
    })
  })

  it('turning a chip on within a partial selection adds it; the full set collapses to no filter', () => {
    const { onChange } = setup({ tags: ['новый контент', 'удалён контент', 'изменён текст', 'исправление ссылок'] })
    expect(screen.getByRole('button', { name: /техническое/ }).getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(screen.getByRole('button', { name: /техническое/ }))
    expect(onChange).toHaveBeenCalledWith({ tags: [], substantive: false })
  })

  it('"все" clears tags and substantive, "только содержательные" sets substantive', () => {
    const { onChange } = setup({ substantive: true })
    fireEvent.click(screen.getByRole('button', { name: 'все' }))
    expect(onChange).toHaveBeenLastCalledWith({ tags: [], substantive: false })
    fireEvent.click(screen.getByRole('button', { name: 'только содержательные' }))
    expect(onChange).toHaveBeenLastCalledWith({ tags: [], substantive: true })
  })

  it('in substantive mode only the three substantive chips are pressed', () => {
    setup({ substantive: true })
    expect(screen.getAllByRole('button', { pressed: true }).filter((b) => /\d$/.test(b.textContent ?? ''))).toHaveLength(3)
  })
})

describe('ChangeFilters: section', () => {
  it('picks a section from the tree built from overview.sections', () => {
    const { onChange } = setup()
    fireEvent.click(screen.getByRole('button', { name: /Раздел/ }))
    const tree = screen.getByRole('tree')
    expect(within(tree).getByText('about')).toBeTruthy()
    fireEvent.click(within(tree).getByText('programs'))
    expect(onChange).toHaveBeenCalledWith({ section: '/programs' })
  })
})

describe('ChangeFilters: search', () => {
  it('waits 300 ms and ignores one character', () => {
    const { onChange } = setup()
    const input = screen.getByRole('searchbox')
    type(input, 'ц')
    act(() => void vi.advanceTimersByTime(400))
    expect(onChange).not.toHaveBeenCalled()
    type(input, 'це')
    act(() => void vi.advanceTimersByTime(299))
    expect(onChange).not.toHaveBeenCalled()
    act(() => void vi.advanceTimersByTime(2))
    expect(onChange).toHaveBeenCalledTimes(1)
    expect(onChange).toHaveBeenCalledWith({ q: 'це' })
  })

  it('clearing the text clears the filter', () => {
    const { onChange } = setup({ q: 'цена' })
    const input = screen.getByRole('searchbox') as HTMLInputElement
    expect(input.value).toBe('цена')
    type(input, '')
    act(() => void vi.advanceTimersByTime(300))
    expect(onChange).toHaveBeenCalledWith({ q: '' })
  })
})

describe('ChangeFilters: stat and reset', () => {
  it('shows "Показано X из Y карточек"', () => {
    setup({}, { shown: 5, total: 12 })
    expect(screen.getByText('Показано 5 из 12 карточек')).toBeTruthy()
  })

  it('hides the reset link without filters', () => {
    setup()
    expect(screen.queryByRole('button', { name: 'Сбросить фильтры' })).toBeNull()
  })

  it.each([
    ['tags', { tags: ['новый контент'] }],
    ['substantive', { substantive: true }],
    ['section', { section: '/about' }],
    ['q', { q: 'цена' }]
  ])('shows the reset link when %s is set and calls onReset', (_name, params) => {
    const { onReset } = setup(params)
    fireEvent.click(screen.getByRole('button', { name: 'Сбросить фильтры' }))
    expect(onReset).toHaveBeenCalledTimes(1)
  })
})

describe('tag filter rules (shared with MobileFilters)', () => {
  const all = ['новый контент', 'удалён контент', 'изменён текст', 'исправление ссылок', 'техническое']

  it('no filter means every tag is enabled; substantive means the three substantive ones', () => {
    expect(enabledTagList({ tags: [], substantive: false }, all)).toEqual(all)
    expect(enabledTagList({ tags: ['изменён текст'], substantive: false }, all)).toEqual(['изменён текст'])
    expect(enabledTagList({ tags: [], substantive: true }, all)).toEqual(['новый контент', 'удалён контент', 'изменён текст'])
  })

  it('turning one tag off keeps the rest, turning the last back on clears the filter', () => {
    const off = toggleTagFilter({ tags: [], substantive: false }, all, 'техническое')
    expect(off).toEqual({ tags: ['новый контент', 'удалён контент', 'изменён текст', 'исправление ссылок'], substantive: false })
    expect(toggleTagFilter(off, all, 'техническое')).toEqual({ tags: [], substantive: false })
  })

  it('toggling from the substantive preset leaves the substantive tags and drops the flag', () => {
    expect(toggleTagFilter({ tags: [], substantive: true }, all, 'изменён текст')).toEqual({ tags: ['новый контент', 'удалён контент'], substantive: false })
  })
})
