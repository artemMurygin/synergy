import { describe, expect, it, vi } from 'vitest'
import { BackendEndpoint } from './backend-endpoint'
import { BackendUrl } from './backend-url'

const url = (raw: string): BackendUrl => {
  const parsed = BackendUrl.parse(raw)
  if (!parsed) throw new Error(`invalid test url: ${raw}`)
  return parsed
}

describe('BackendEndpoint', () => {
  it('returns the initial address', () => {
    expect(new BackendEndpoint(url('https://a.ru')).get()).toBe('https://a.ru')
  })

  it('set with the same address returns false and does not notify', () => {
    const endpoint = new BackendEndpoint(url('https://a.ru'))
    const listener = vi.fn()
    endpoint.onChange(listener)
    expect(endpoint.set(url('https://a.ru'))).toBe(false)
    expect(listener).not.toHaveBeenCalled()
  })

  it('set with a new address updates and notifies all subscribers', () => {
    const endpoint = new BackendEndpoint(url('https://a.ru'))
    const l1 = vi.fn()
    const l2 = vi.fn()
    endpoint.onChange(l1)
    endpoint.onChange(l2)
    expect(endpoint.set(url('https://b.ru'))).toBe(true)
    expect(endpoint.get()).toBe('https://b.ru')
    expect(l1).toHaveBeenCalledWith('https://b.ru')
    expect(l2).toHaveBeenCalledWith('https://b.ru')
  })

  it('unsubscribe stops notifications', () => {
    const endpoint = new BackendEndpoint(url('https://a.ru'))
    const listener = vi.fn()
    const off = endpoint.onChange(listener)
    off()
    endpoint.set(url('https://b.ru'))
    expect(listener).not.toHaveBeenCalled()
  })
})
