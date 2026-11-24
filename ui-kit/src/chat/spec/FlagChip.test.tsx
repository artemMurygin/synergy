import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { FlagChip } from './FlagChip'

describe('FlagChip', () => {
  it('shows the label without "да"', () => {
    render(<FlagChip label="Господдержка" />)
    expect(screen.getByText('Господдержка')).toBeTruthy()
    expect(screen.queryByText(/да/i)).toBeNull()
  })

  it('has the badge-check icon, hidden from assistive tech', () => {
    const { container } = render(<FlagChip label="Господдержка" />)
    const icon = container.querySelector('svg')
    expect(icon?.getAttribute('class')).toContain('lucide-badge-check')
    expect(icon?.getAttribute('aria-hidden')).toBe('true')
  })

  it('uses success-soft background and ink-80 text', () => {
    render(<FlagChip label="Господдержка" />)
    const label = screen.getByText('Господдержка')
    expect(label.className).toContain('text-ink-80')
    expect(label.parentElement?.className).toContain('bg-success-soft')
  })
})
