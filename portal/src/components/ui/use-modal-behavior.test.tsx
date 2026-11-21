import { useRef, useState } from 'react'
import { act, cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useModalBehavior } from './use-modal-behavior'

interface HarnessProps {
  initialOpen?: boolean
  onClose?: () => void
  dismissible?: boolean
  lockScroll?: boolean
  withFallback?: boolean
  autofocus?: boolean
}

function Harness({ initialOpen = false, onClose = () => {}, dismissible, lockScroll, withFallback, autofocus }: HarnessProps) {
  const [open, setOpen] = useState(initialOpen)
  const ref = useRef<HTMLDivElement>(null)
  const fallbackRef = useRef<HTMLButtonElement>(null)
  useModalBehavior(ref, {
    open,
    onClose: () => {
      onClose()
      setOpen(false)
    },
    dismissible,
    lockScroll,
    returnFocusFallback: withFallback ? fallbackRef : undefined
  })
  return (
    <div>
      <button onClick={() => setOpen(true)}>opener</button>
      <button ref={fallbackRef}>fallback</button>
      {open ? (
        <div ref={ref} tabIndex={-1} data-testid="container">
          <button>first</button>
          <input aria-label="field" data-autofocus={autofocus ? '' : undefined} />
          <button>last</button>
        </div>
      ) : null}
    </div>
  )
}

describe('useModalBehavior', () => {
  afterEach(() => {
    cleanup()
    document.body.style.overflow = ''
  })

  it('moves focus to [data-autofocus] on open', () => {
    render(<Harness initialOpen autofocus />)
    expect(document.activeElement).toBe(screen.getByLabelText('field'))
  })

  it('moves focus to the first field when there is no [data-autofocus]', () => {
    render(<Harness initialOpen />)
    expect(document.activeElement).toBe(screen.getByLabelText('field'))
  })

  it('cycles Tab and Shift+Tab inside the container', async () => {
    const user = userEvent.setup()
    render(<Harness initialOpen />)
    await user.tab()
    expect(document.activeElement).toBe(screen.getByText('last'))
    await user.tab()
    expect(document.activeElement).toBe(screen.getByText('first'))
    await user.tab({ shift: true })
    expect(document.activeElement).toBe(screen.getByText('last'))
  })

  it('calls onClose on Escape when dismissible', async () => {
    const onClose = vi.fn()
    const user = userEvent.setup()
    render(<Harness initialOpen onClose={onClose} />)
    await user.keyboard('{Escape}')
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('ignores Escape when not dismissible', async () => {
    const onClose = vi.fn()
    const user = userEvent.setup()
    render(<Harness initialOpen onClose={onClose} dismissible={false} />)
    await user.keyboard('{Escape}')
    expect(onClose).not.toHaveBeenCalled()
  })

  it('locks body scroll while open and restores the previous value on close', async () => {
    document.body.style.overflow = 'scroll'
    const user = userEvent.setup()
    render(<Harness />)
    await user.click(screen.getByText('opener'))
    expect(document.body.style.overflow).toBe('hidden')
    await user.keyboard('{Escape}')
    expect(document.body.style.overflow).toBe('scroll')
    document.body.style.overflow = ''
  })

  it('restores body scroll on unmount', () => {
    document.body.style.overflow = ''
    const { unmount } = render(<Harness initialOpen />)
    expect(document.body.style.overflow).toBe('hidden')
    unmount()
    expect(document.body.style.overflow).toBe('')
  })

  it('does not lock scroll when lockScroll is false', () => {
    document.body.style.overflow = ''
    render(<Harness initialOpen lockScroll={false} />)
    expect(document.body.style.overflow).toBe('')
  })

  it('returns focus to the element active at open time', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await user.click(screen.getByText('opener'))
    await user.keyboard('{Escape}')
    expect(document.activeElement).toBe(screen.getByText('opener'))
  })

  it('returns focus to the fallback when the opener is gone from the DOM', async () => {
    const user = userEvent.setup()
    function Gone() {
      const [open, setOpen] = useState(false)
      const [showOpener, setShowOpener] = useState(true)
      const ref = useRef<HTMLDivElement>(null)
      const fb = useRef<HTMLButtonElement>(null)
      useModalBehavior(ref, { open, onClose: () => setOpen(false), returnFocusFallback: fb })
      return (
        <div>
          {showOpener ? (
            <button
              onClick={() => {
                setOpen(true)
              }}
            >
              opener
            </button>
          ) : null}
          <button ref={fb}>fallback</button>
          <button onClick={() => { setShowOpener(false); setOpen(false) }}>remove-and-close</button>
          {open ? (
            <div ref={ref} tabIndex={-1}>
              <button>inside</button>
            </div>
          ) : null}
        </div>
      )
    }
    render(<Gone />)
    await user.click(screen.getByText('opener'))
    await user.click(screen.getByText('remove-and-close'))
    expect(document.activeElement).toBe(screen.getByText('fallback'))
  })

  describe('layer stack', () => {
    function Layer({ name, open, onClose }: { name: string; open: boolean; onClose: () => void }) {
      const ref = useRef<HTMLDivElement>(null)
      useModalBehavior(ref, { open, onClose })
      return open ? (
        <div ref={ref} tabIndex={-1} data-testid={name}>
          <button>{name}-first</button>
          <button>{name}-last</button>
        </div>
      ) : null
    }
    function Stack({ onCloseA, onCloseB }: { onCloseA: () => void; onCloseB: () => void }) {
      const [a, setA] = useState(true)
      const [b, setB] = useState(false)
      return (
        <div>
          <Layer name="a" open={a} onClose={() => { onCloseA(); setA(false) }} />
          <button onClick={() => setB(true)}>open-b</button>
          <Layer name="b" open={b} onClose={() => { onCloseB(); setB(false) }} />
        </div>
      )
    }

    it('Escape closes only the topmost layer', async () => {
      const onCloseA = vi.fn()
      const onCloseB = vi.fn()
      const user = userEvent.setup()
      render(<Stack onCloseA={onCloseA} onCloseB={onCloseB} />)
      act(() => screen.getByText('open-b').click())
      await user.keyboard('{Escape}')
      expect(onCloseB).toHaveBeenCalledTimes(1)
      expect(onCloseA).not.toHaveBeenCalled()
      await user.keyboard('{Escape}')
      expect(onCloseA).toHaveBeenCalledTimes(1)
    })

    it('Tab cycles only inside the topmost layer', async () => {
      const user = userEvent.setup()
      render(<Stack onCloseA={() => {}} onCloseB={() => {}} />)
      act(() => screen.getByText('open-b').click())
      expect(screen.getByTestId('b').contains(document.activeElement)).toBe(true)
      await user.tab()
      await user.tab()
      await user.tab()
      expect(screen.getByTestId('b').contains(document.activeElement)).toBe(true)
    })

    it('keeps body scroll locked until the last layer closes', async () => {
      document.body.style.overflow = ''
      const user = userEvent.setup()
      render(<Stack onCloseA={() => {}} onCloseB={() => {}} />)
      act(() => screen.getByText('open-b').click())
      await user.keyboard('{Escape}')
      expect(document.body.style.overflow).toBe('hidden')
      await user.keyboard('{Escape}')
      expect(document.body.style.overflow).toBe('')
    })

    it('restores body scroll when layers unmount together, parent cleanup first', () => {
      document.body.style.overflow = ''
      const { unmount } = render(
        <div>
          <Layer name="a" open onClose={() => {}} />
          <Layer name="b" open onClose={() => {}} />
        </div>
      )
      expect(document.body.style.overflow).toBe('hidden')
      unmount()
      expect(document.body.style.overflow).toBe('')
    })
  })
})
