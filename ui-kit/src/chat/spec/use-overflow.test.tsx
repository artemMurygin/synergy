import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { useOverflow } from './use-overflow'

const sizes = { scrollHeight: 20, clientHeight: 20 }
const observers: FakeObserver[] = []

class FakeObserver implements ResizeObserver {
  disconnected = false
  constructor(readonly callback: ResizeObserverCallback) {
    observers.push(this)
  }
  observe() {
    return undefined
  }
  unobserve() {
    return undefined
  }
  disconnect() {
    this.disconnected = true
  }
}

function Harness({ text }: { text: string }) {
  const { ref, overflowing } = useOverflow<HTMLDivElement>(text)
  return (
    <div>
      <div ref={ref} data-testid="box">
        {text}
      </div>
      <output data-testid="state">{String(overflowing)}</output>
    </div>
  )
}

beforeEach(() => {
  sizes.scrollHeight = 20
  sizes.clientHeight = 20
  observers.length = 0
  Object.defineProperty(HTMLElement.prototype, 'scrollHeight', { configurable: true, get: () => sizes.scrollHeight })
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => sizes.clientHeight })
  globalThis.ResizeObserver = FakeObserver
})

afterEach(() => {
  Reflect.deleteProperty(HTMLElement.prototype, 'scrollHeight')
  Reflect.deleteProperty(HTMLElement.prototype, 'clientHeight')
})

describe('useOverflow', () => {
  it('is false when the content fits', () => {
    render(<Harness text="short" />)
    expect(screen.getByTestId('state').textContent).toBe('false')
  })

  it('is true when scrollHeight exceeds clientHeight', () => {
    sizes.scrollHeight = 60
    render(<Harness text="long" />)
    expect(screen.getByTestId('state').textContent).toBe('true')
  })

  it('recomputes when the observed element is resized', () => {
    render(<Harness text="text" />)
    sizes.scrollHeight = 60
    act(() => {
      observers.forEach((o) => {
        o.callback([], o)
      })
    })
    expect(screen.getByTestId('state').textContent).toBe('true')
  })

  it('recomputes when the text changes', () => {
    const { rerender } = render(<Harness text="a" />)
    expect(screen.getByTestId('state').textContent).toBe('false')
    sizes.scrollHeight = 60
    rerender(<Harness text="b" />)
    expect(screen.getByTestId('state').textContent).toBe('true')
  })

  it('disconnects the observer on unmount', () => {
    const { unmount } = render(<Harness text="a" />)
    expect(observers.length).toBeGreaterThan(0)
    unmount()
    observers.forEach((o) => {
      expect(o.disconnected).toBe(true)
    })
  })
})
