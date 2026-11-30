import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TreeSelect, type TreeSelectNode } from './tree-select'

afterEach(cleanup)

const nodes: TreeSelectNode[] = [
  {
    value: '/about',
    label: 'О университете',
    count: 9,
    children: [
      { value: '/about/blog', label: 'Блог', count: 4 },
      { value: '/about/education_articles', label: 'Статьи', count: 5 }
    ]
  },
  { value: '/programs', label: 'Программы', count: 10 },
  { value: '/courses', count: 4 }
]

function setup(value: string | null = null) {
  const onChange = vi.fn()
  render(
    <TreeSelect
      nodes={nodes}
      value={value}
      onChange={onChange}
      searchPlaceholder="Раздел или часть адреса"
      allLabel="Все разделы"
      ariaLabel="Раздел сайта"
    />
  )
  const trigger = screen.getByRole('button', { name: /Раздел сайта/ })
  return { onChange, trigger }
}

const open = async (trigger: HTMLElement) => {
  await userEvent.click(trigger)
  return screen.getByPlaceholderText('Раздел или часть адреса')
}

const labels = () => screen.queryAllByRole('treeitem').map((el) => el.getAttribute('data-value'))

describe('TreeSelect', () => {
  it('trigger shows allLabel or the current value', () => {
    const { trigger } = setup()
    expect(trigger.textContent).toContain('Все разделы')
    cleanup()
    const second = setup('/about/blog')
    expect(second.trigger.textContent).toContain('/about/blog')
  })

  it('opens a popover with search, "all" item, collapsed tree with counts and reset', async () => {
    const { trigger } = setup()
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
    const input = await open(trigger)
    expect(trigger.getAttribute('aria-expanded')).toBe('true')
    expect(document.activeElement).toBe(input)
    expect(labels()).toEqual([null, '/about', '/programs', '/courses'])
    expect(screen.getByRole('treeitem', { name: /О университете/ }).textContent).toContain('9')
    expect(screen.getByRole('button', { name: 'Сбросить' })).toBeTruthy()
  })

  it('applies a clicked node and closes', async () => {
    const { trigger, onChange } = setup()
    await open(trigger)
    await userEvent.click(screen.getByRole('treeitem', { name: /Программы/ }))
    expect(onChange).toHaveBeenCalledWith('/programs')
    expect(screen.queryByRole('tree')).toBeNull()
  })

  it('reset applies null', async () => {
    const { trigger, onChange } = setup('/programs')
    await open(trigger)
    await userEvent.click(screen.getByRole('button', { name: 'Сбросить' }))
    expect(onChange).toHaveBeenCalledWith(null)
  })

  it('keyboard: arrows select, right/left expand/collapse, Enter applies', async () => {
    const { trigger, onChange } = setup()
    await open(trigger)
    await userEvent.keyboard('{ArrowDown}')
    await userEvent.keyboard('{ArrowRight}')
    expect(labels()).toEqual([null, '/about', '/about/blog', '/about/education_articles', '/programs', '/courses'])
    await userEvent.keyboard('{ArrowDown}{ArrowDown}')
    await userEvent.keyboard('{Enter}')
    expect(onChange).toHaveBeenCalledWith('/about/education_articles')
  })

  it('ArrowLeft collapses an expanded node', async () => {
    const { trigger } = setup()
    await open(trigger)
    await userEvent.keyboard('{ArrowDown}{ArrowRight}')
    await userEvent.keyboard('{ArrowLeft}')
    expect(labels()).toEqual([null, '/about', '/programs', '/courses'])
  })

  it('Enter on the "all" item applies null', async () => {
    const { trigger, onChange } = setup('/programs')
    await open(trigger)
    await userEvent.keyboard('{Enter}')
    expect(onChange).toHaveBeenCalledWith(null)
  })

  it('Escape closes without changes and returns focus to the trigger', async () => {
    const { trigger, onChange } = setup()
    await open(trigger)
    await userEvent.keyboard('{Escape}')
    expect(onChange).not.toHaveBeenCalled()
    expect(screen.queryByRole('tree')).toBeNull()
    expect(document.activeElement).toBe(trigger)
  })

  it('search by path substring expands matching branches', async () => {
    const { trigger } = setup()
    const input = await open(trigger)
    await userEvent.type(input, 'blog')
    expect(labels()).toEqual([null, '/about', '/about/blog'])
  })

  it('search with no matches shows a message', async () => {
    const { trigger } = setup()
    const input = await open(trigger)
    await userEvent.type(input, 'zzz')
    expect(labels()).toEqual([null])
    expect(screen.getByText('Ничего не найдено')).toBeTruthy()
  })

  it('opens with the branch of the current value expanded', async () => {
    const { trigger } = setup('/about/blog')
    await open(trigger)
    expect(labels()).toContain('/about/blog')
    expect(screen.getByRole('treeitem', { name: /Блог/ }).getAttribute('aria-selected')).toBe('true')
  })
})

describe('TreeSelect inline', () => {
  it('draws the popover in the flow, not absolute, so a scrolling sheet does not clip it', async () => {
    render(<TreeSelect nodes={nodes} value={null} onChange={() => {}} searchPlaceholder="s" allLabel="Все разделы" ariaLabel="Раздел сайта" inline />)
    await userEvent.click(screen.getByRole('button', { name: /Раздел сайта/ }))
    const popover = screen.getByRole('dialog')
    expect(popover.className).toContain('relative')
    expect(popover.className).not.toContain('absolute')
  })

  it('does not close on mousedown outside (layout would shift before click), closes on click outside', async () => {
    render(
      <div>
        <button type="button">снаружи</button>
        <TreeSelect nodes={nodes} value={null} onChange={() => {}} searchPlaceholder="s" allLabel="Все разделы" ariaLabel="Раздел сайта" inline />
      </div>
    )
    await userEvent.click(screen.getByRole('button', { name: /Раздел сайта/ }))
    const outside = screen.getByRole('button', { name: 'снаружи' })
    fireEvent.mouseDown(outside)
    expect(screen.queryByRole('dialog')).not.toBeNull()
    await userEvent.click(outside)
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})
