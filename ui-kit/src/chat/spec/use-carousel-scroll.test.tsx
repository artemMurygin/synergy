import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useCarouselScroll } from './use-carousel-scroll'

const CARD = 100
const GAP = 10
const VIEW = 250
const scrollTo = vi.fn()

function Harness({ total }: { total: number }) {
  const { index, total: count, canPrev, canNext, prev, next, setStrip } = useCarouselScroll(total)
  return (
    <div>
      <div ref={setStrip} data-testid="strip">
        {Array.from({ length: total }, (_, i) => (
          <div key={i} data-testid={`card-${String(i)}`} />
        ))}
      </div>
      <output data-testid="state">{`${String(index)}/${String(count)}/${String(canPrev)}/${String(canNext)}`}</output>
      <button onClick={prev}>prev</button>
      <button onClick={next}>next</button>
    </div>
  )
}

function layout(total: number) {
  const strip = screen.getByTestId('strip')
  Object.defineProperty(strip, 'clientWidth', { configurable: true, value: VIEW })
  Object.defineProperty(strip, 'scrollWidth', { configurable: true, value: total * CARD + (total - 1) * GAP })
  for (let i = 0; i < total; i++) {
    Object.defineProperty(screen.getByTestId(`card-${String(i)}`), 'offsetLeft', {
      configurable: true,
      value: i * (CARD + GAP),
    })
  }
  strip.scrollTo = scrollTo
  return strip
}

function scrollBy(strip: HTMLElement, left: number) {
  strip.scrollLeft = left
  act(() => {
    fireEvent.scroll(strip)
  })
}

const state = () => screen.getByTestId('state').textContent

describe('useCarouselScroll', () => {
  beforeEach(() => {
    scrollTo.mockClear()
  })

  it('a quick second click continues from the card the first one is heading to', async () => {
    render(<Harness total={10} />)
    const strip = layout(10)
    scrollBy(strip, 0)
    await userEvent.click(screen.getByRole('button', { name: 'next' }))
    await userEvent.click(screen.getByRole('button', { name: 'next' }))
    expect(scrollTo).toHaveBeenNthCalledWith(1, { left: CARD + GAP, behavior: 'smooth' })
    expect(scrollTo).toHaveBeenNthCalledWith(2, { left: 2 * (CARD + GAP), behavior: 'smooth' })
  })

  it('starts at the first card: prev is off, next is on', () => {
    render(<Harness total={10} />)
    const strip = layout(10)
    scrollBy(strip, 0)
    expect(state()).toBe('0/10/false/true')
  })

  it('tracks the card nearest to the start when scrolled by a gesture', () => {
    render(<Harness total={10} />)
    const strip = layout(10)
    scrollBy(strip, 5 * (CARD + GAP) + 8)
    expect(state()).toBe('5/10/true/true')
  })

  it('at the end the last card is current and next is off', () => {
    render(<Harness total={10} />)
    const strip = layout(10)
    scrollBy(strip, 10 * CARD + 9 * GAP - VIEW)
    expect(state()).toBe('9/10/true/false')
  })

  it('next and prev scroll to the neighbour card', async () => {
    render(<Harness total={10} />)
    const strip = layout(10)
    scrollBy(strip, 2 * (CARD + GAP))
    await userEvent.click(screen.getByRole('button', { name: 'next' }))
    expect(scrollTo).toHaveBeenLastCalledWith(expect.objectContaining({ left: 3 * (CARD + GAP) }))
    scrollBy(strip, 3 * (CARD + GAP))
    await userEvent.click(screen.getByRole('button', { name: 'prev' }))
    expect(scrollTo).toHaveBeenLastCalledWith(expect.objectContaining({ left: 2 * (CARD + GAP) }))
  })

  it('does nothing at the edges', async () => {
    render(<Harness total={3} />)
    const strip = layout(3)
    scrollBy(strip, 0)
    await userEvent.click(screen.getByRole('button', { name: 'prev' }))
    expect(scrollTo).not.toHaveBeenCalled()
  })
})
