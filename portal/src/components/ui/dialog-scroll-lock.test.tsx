import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { Dialog } from './dialog'

describe('Dialog scroll lock', () => {
  afterEach(() => {
    cleanup()
    document.body.style.overflow = ''
  })

  it('locks body scroll while open', () => {
    render(<Dialog open onClose={() => {}} title="T" />)
    expect(document.body.style.overflow).toBe('hidden')
  })

  it('restores body scroll after close', () => {
    document.body.style.overflow = 'auto'
    const { rerender } = render(<Dialog open onClose={() => {}} title="T" />)
    rerender(<Dialog open={false} onClose={() => {}} title="T" />)
    expect(document.body.style.overflow).toBe('auto')
  })

  it('restores body scroll on unmount', () => {
    const { unmount } = render(<Dialog open onClose={() => {}} title="T" />)
    unmount()
    expect(document.body.style.overflow).toBe('')
  })
})
