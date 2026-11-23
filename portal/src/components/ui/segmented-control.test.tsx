import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SegmentedControl } from './segmented-control'

const options = [
  { value: 'skills', label: 'По навыкам' },
  { value: 'agents', label: 'По агентам' }
]

afterEach(cleanup)

describe('SegmentedControl', () => {
  it('is a labelled group of buttons with aria-pressed', () => {
    render(<SegmentedControl options={options} value="agents" onChange={() => {}} aria-label="Вид" />)
    expect(screen.getByRole('group', { name: 'Вид' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'По навыкам' }).getAttribute('aria-pressed')).toBe('false')
    expect(screen.getByRole('button', { name: 'По агентам' }).getAttribute('aria-pressed')).toBe('true')
  })

  it('calls onChange for an inactive segment only', async () => {
    const onChange = vi.fn()
    render(<SegmentedControl options={options} value="agents" onChange={onChange} aria-label="Вид" />)
    await userEvent.click(screen.getByRole('button', { name: 'По агентам' }))
    expect(onChange).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'По навыкам' }))
    expect(onChange).toHaveBeenCalledWith('skills')
  })

  it('styles active and inactive segments by tokens', () => {
    render(<SegmentedControl options={options} value="agents" onChange={() => {}} aria-label="Вид" />)
    expect(screen.getByRole('button', { name: 'По агентам' }).className).toContain('bg-surface')
    expect(screen.getByRole('button', { name: 'По навыкам' }).className).toContain('text-ink-60')
  })

  it('splits the width equally with fullWidth', () => {
    render(<SegmentedControl options={options} value="agents" onChange={() => {}} aria-label="Вид" fullWidth />)
    expect(screen.getByRole('group').className).toContain('w-full')
    expect(screen.getByRole('button', { name: 'По навыкам' }).className).toContain('flex-1')
  })
})
