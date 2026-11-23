import { act, renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { MemoryRouter, useLocation, useNavigationType } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { useViewParam } from './use-view-param'

function setup(url: string, onChange?: () => void) {
  const wrapper = ({ children }: { children: ReactNode }) => <MemoryRouter initialEntries={[url]}>{children}</MemoryRouter>
  return renderHook(
    () => ({ v: useViewParam(onChange ? { onChange } : undefined), loc: useLocation(), nav: useNavigationType() }),
    { wrapper }
  )
}

describe('useViewParam', () => {
  it('defaults to skills without the parameter or with an unknown value', () => {
    expect(setup('/roadmap').result.current.v.view).toBe('skills')
    expect(setup('/roadmap?view=weird').result.current.v.view).toBe('skills')
    expect(setup('/roadmap?view=agents').result.current.v.view).toBe('agents')
  })

  it('sets and removes the parameter, keeping the others, and pushes history', () => {
    const { result } = setup('/roadmap?skill=s1&x=1')
    act(() => result.current.v.setView('agents'))
    expect(result.current.loc.search).toBe('?skill=s1&x=1&view=agents')
    expect(result.current.v.view).toBe('agents')
    expect(result.current.nav).toBe('PUSH')
    act(() => result.current.v.setView('skills'))
    expect(result.current.loc.search).toBe('?skill=s1&x=1')
    expect(result.current.nav).toBe('PUSH')
  })

  it('calls onChange when the view changes', () => {
    const onChange = vi.fn()
    const { result } = setup('/roadmap', onChange)
    act(() => result.current.v.setView('agents'))
    expect(onChange).toHaveBeenCalledTimes(1)
  })
})
