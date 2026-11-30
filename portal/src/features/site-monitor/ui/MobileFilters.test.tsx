import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as api from '../model/site-monitor.api'
import { cardsPageFixture, reportOverviewFixture } from '../model/site-monitor.fixtures'
import { ChangedMobileFilters, PageMobileFilters } from './MobileFilters'

vi.mock('../model/site-monitor.api')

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

function setupChanged(params: Partial<typeof empty> = {}) {
  const onChange = vi.fn()
  const onReset = vi.fn()
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <ChangedMobileFilters
        date="2026-11-26"
        tags={overview.tags}
        sections={overview.sections}
        params={{ ...empty, ...params }}
        shown={5}
        total={12}
        onChange={onChange}
        onReset={onReset}
      />
    </QueryClientProvider>
  )
  return { onChange, onReset }
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(api.getCards).mockResolvedValue(cardsPageFixture({ items: [], total: 7, totalAll: 12 }))
})
afterEach(cleanup)

const open = async () => {
  await userEvent.click(screen.getByRole('button', { name: /^Фильтры/ }))
  return screen.getByRole('dialog', { name: 'Фильтры' })
}

describe('ChangedMobileFilters: the row', () => {
  it('shows the search, the filters button and the counters', () => {
    setupChanged()
    expect(screen.getByRole('searchbox', { name: 'Поиск по карточкам' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Фильтры' })).toBeTruthy()
    expect(screen.getByText('Показано 5 из 12 карточек')).toBeTruthy()
  })

  it('counts the set filters without the search', () => {
    setupChanged({ tags: ['изменён текст'], section: '/about/price', q: 'цена' })
    expect(screen.getByRole('button', { name: 'Фильтры · 2' })).toBeTruthy()
  })

  it('the substantive preset counts as one filter', () => {
    setupChanged({ substantive: true })
    expect(screen.getByRole('button', { name: 'Фильтры · 1' })).toBeTruthy()
  })

  it('applies the search after the debounce, from 2 characters', () => {
    vi.useFakeTimers()
    const { onChange } = setupChanged()
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'ц' } })
    vi.advanceTimersByTime(400)
    expect(onChange).not.toHaveBeenCalled()
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'цена' } })
    vi.advanceTimersByTime(299)
    expect(onChange).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(onChange).toHaveBeenCalledWith({ q: 'цена' })
    vi.useRealTimers()
  })
})

describe('ChangedMobileFilters: the sheet', () => {
  it('lists the tags as checkboxes with counts, all on without a filter', async () => {
    setupChanged()
    const dialog = await open()
    const boxes = within(dialog).getAllByRole('checkbox', { name: /новый контент|удалён контент|изменён текст|исправление ссылок|техническое/ })
    expect(boxes).toHaveLength(5)
    expect(boxes.every((b) => (b as HTMLInputElement).checked)).toBe(true)
    expect(within(dialog).getByRole('checkbox', { name: /новый контент\s+46/ })).toBeTruthy()
    expect(within(dialog).getByRole('checkbox', { name: 'Только содержательные' })).toBeTruthy()
  })

  it('keeps changes as a draft and applies them with the button', async () => {
    const { onChange } = setupChanged()
    const dialog = await open()
    await userEvent.click(within(dialog).getByRole('checkbox', { name: /техническое/ }))
    expect(onChange).not.toHaveBeenCalled()
    await userEvent.click(within(dialog).getByRole('button', { name: /^Показать/ }))
    expect(onChange).toHaveBeenCalledWith({
      tags: ['новый контент', 'удалён контент', 'изменён текст', 'исправление ссылок'],
      substantive: false,
      section: null
    })
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('all tags on again means no filter', async () => {
    const { onChange } = setupChanged()
    const dialog = await open()
    const box = within(dialog).getByRole('checkbox', { name: /техническое/ })
    await userEvent.click(box)
    await userEvent.click(box)
    await userEvent.click(within(dialog).getByRole('button', { name: /^Показать/ }))
    expect(onChange).toHaveBeenCalledWith({ tags: [], substantive: false, section: null })
  })

  it('closing without the button drops the draft', async () => {
    const { onChange } = setupChanged()
    let dialog = await open()
    await userEvent.click(within(dialog).getByRole('checkbox', { name: /техническое/ }))
    await userEvent.keyboard('{Escape}')
    expect(onChange).not.toHaveBeenCalled()
    dialog = await open()
    expect((within(dialog).getByRole('checkbox', { name: /техническое/ }) as HTMLInputElement).checked).toBe(true)
  })

  it('the substantive checkbox sets the preset', async () => {
    const { onChange } = setupChanged()
    const dialog = await open()
    await userEvent.click(within(dialog).getByRole('checkbox', { name: 'Только содержательные' }))
    await userEvent.click(within(dialog).getByRole('button', { name: /^Показать/ }))
    expect(onChange).toHaveBeenCalledWith({ tags: [], substantive: true, section: null })
  })

  it('"Сбросить" empties the draft, applying sends the empty filter', async () => {
    const { onChange } = setupChanged({ tags: ['изменён текст'], section: '/about/price' })
    const dialog = await open()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Сбросить' }))
    expect((within(dialog).getByRole('checkbox', { name: /техническое/ }) as HTMLInputElement).checked).toBe(true)
    await userEvent.click(within(dialog).getByRole('button', { name: /^Показать/ }))
    expect(onChange).toHaveBeenCalledWith({ tags: [], substantive: false, section: null })
  })

  it('the button shows the number of cards for the draft from the cards query', async () => {
    let resolve: (page: ReturnType<typeof cardsPageFixture>) => void = () => {}
    vi.mocked(api.getCards).mockReturnValueOnce(new Promise((r) => (resolve = r)))
    setupChanged({ q: 'цена' })
    const dialog = await open()
    expect(within(dialog).getByRole('button', { name: 'Показать' })).toBeTruthy()
    resolve(cardsPageFixture({ items: [], total: 7, totalAll: 12 }))
    expect(await within(dialog).findByRole('button', { name: 'Показать 7 карточек' })).toBeTruthy()
    expect(api.getCards).toHaveBeenLastCalledWith('2026-11-26', expect.objectContaining({ q: 'цена', page: 1 }))
    await userEvent.click(within(dialog).getByRole('checkbox', { name: /техническое/ }))
    await waitFor(() =>
      expect(api.getCards).toHaveBeenLastCalledWith('2026-11-26', expect.objectContaining({ tags: ['новый контент', 'удалён контент', 'изменён текст', 'исправление ссылок'] }))
    )
  })

  it('the section popover closes on Esc first, the sheet stays', async () => {
    setupChanged()
    const dialog = await open()
    await userEvent.click(within(dialog).getByRole('button', { name: /Раздел/ }))
    expect(screen.getByRole('tree')).toBeTruthy()
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('tree')).toBeNull()
    expect(screen.getByRole('dialog', { name: 'Фильтры' })).toBeTruthy()
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('picking a section goes into the draft', async () => {
    const { onChange } = setupChanged()
    const dialog = await open()
    await userEvent.click(within(dialog).getByRole('button', { name: /Раздел/ }))
    await userEvent.click(screen.getByRole('treeitem', { name: /\/about/ }))
    expect(onChange).not.toHaveBeenCalled()
    await userEvent.click(within(dialog).getByRole('button', { name: /^Показать/ }))
    expect(onChange).toHaveBeenCalledWith({ tags: [], substantive: false, section: '/about' })
  })
})

describe('section tree placement in sheets', () => {
  const isInline = () => {
    const tree = screen.getByRole('tree')
    return tree.closest('.relative.w-full') !== null && tree.closest('.absolute') === null
  }

  it('the changed sheet opens the tree in the flow', async () => {
    setupChanged()
    const dialog = await open()
    await userEvent.click(within(dialog).getByRole('button', { name: /Раздел/ }))
    expect(isInline()).toBe(true)
  })

  it('the page sheet opens the tree in the flow', async () => {
    render(<PageMobileFilters sections={[{ section: '/about', count: 3 }]} section={null} q="" onChange={vi.fn()} searchLabel="Поиск" />)
    const dialog = await open()
    await userEvent.click(within(dialog).getByRole('button', { name: /Раздел/ }))
    expect(isInline()).toBe(true)
  })
})

describe('PageMobileFilters', () => {
  const setupPages = (extra = {}) => {
    const onChange = vi.fn()
    render(
      <PageMobileFilters
        sections={[{ section: '/about', count: 3 }]}
        section={null}
        q=""
        onChange={onChange}
        searchLabel="Поиск по страницам"
        {...extra}
      />
    )
    return { onChange }
  }

  it('shows the row and a sheet with the section and a plain "Показать" button', async () => {
    const { onChange } = setupPages()
    expect(screen.getByRole('searchbox', { name: 'Поиск по страницам' })).toBeTruthy()
    const dialog = await open()
    await userEvent.click(within(dialog).getByRole('button', { name: /Раздел/ }))
    await userEvent.click(screen.getByRole('treeitem', { name: /\/about/ }))
    await userEvent.click(within(dialog).getByRole('button', { name: 'Показать' }))
    expect(onChange).toHaveBeenCalledWith({ section: '/about' })
  })

  it('has the reason in the sheet when given, applied together', async () => {
    const { onChange } = setupPages({
      reason: { value: null, options: [{ value: '', label: 'все 5' }, { value: 'http_404', label: 'удалена 3' }] }
    })
    const dialog = await open()
    await userEvent.click(within(dialog).getByRole('radio', { name: 'удалена 3' }))
    expect(onChange).not.toHaveBeenCalled()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Показать' }))
    expect(onChange).toHaveBeenCalledWith({ section: null, reason: 'http_404' })
  })

  it('counts section and reason as filters', () => {
    setupPages({ section: '/about', reason: { value: 'http_404', options: [] } })
    expect(screen.getByRole('button', { name: 'Фильтры · 2' })).toBeTruthy()
  })
})
