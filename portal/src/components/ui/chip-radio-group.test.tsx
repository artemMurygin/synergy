import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ChipRadioGroup } from './chip-radio-group'

afterEach(cleanup)

const OPTIONS = [
  { value: 'day', label: 'в день' },
  { value: 'week', label: 'в неделю' },
  { value: 'month', label: 'в месяц' }
]

function Harness({ initial = '', onChange = vi.fn() }: { initial?: string; onChange?: (v: string) => void }) {
  const [value, setValue] = useState(initial)
  return (
    <ChipRadioGroup
      name="period"
      label="Период"
      options={OPTIONS}
      value={value}
      onChange={(v) => {
        setValue(v)
        onChange(v)
      }}
    />
  )
}

describe('ChipRadioGroup', () => {
  it('renders a radiogroup of native radios with nothing checked by default', () => {
    render(<Harness />)
    expect(screen.getByRole('radiogroup', { name: 'Период' })).toBeTruthy()
    const radios = screen.getAllByRole('radio') as HTMLInputElement[]
    expect(radios).toHaveLength(3)
    expect(radios.every((r) => r.type === 'radio' && !r.checked)).toBe(true)
  })

  it('marks the selected chip with ink fill and surface text', () => {
    render(<Harness initial="week" />)
    const chip = screen.getByLabelText('в неделю').closest('label')
    expect(chip?.className).toContain('bg-ink')
    expect(chip?.className).toContain('text-surface')
    expect(screen.getByLabelText('в день').closest('label')?.className).not.toContain('bg-ink')
  })

  it('reports a click and moves the selection with arrow keys', async () => {
    const onChange = vi.fn()
    render(<Harness initial="day" onChange={onChange} />)
    const user = userEvent.setup()
    await user.click(screen.getByLabelText('в месяц'))
    expect(onChange).toHaveBeenLastCalledWith('month')
    screen.getByLabelText('в день').focus()
    await user.click(screen.getByLabelText('в день'))
    await user.keyboard('{ArrowRight}')
    expect(onChange).toHaveBeenLastCalledWith('week')
  })
})
