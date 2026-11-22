import { renderHook, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createTestClient, json, queryWrapper, skillFixture, stubFetch } from '@/test/helpers'
import { useSkillsByAgent } from './use-skills'

afterEach(() => vi.unstubAllGlobals())

const body = { groups: [{ agent: { id: 'a1', name: 'Ассистент' }, products: [], skills: [skillFixture] }], total: 1 }

describe('useSkillsByAgent', () => {
  it('does not request anything while disabled', async () => {
    const { calls } = stubFetch(() => json(body))
    const { result } = renderHook(() => useSkillsByAgent(false), { wrapper: queryWrapper(createTestClient()) })
    await new Promise((r) => setTimeout(r, 20))
    expect(calls).toHaveLength(0)
    expect(result.current.isInitialLoad).toBe(false)
    expect(result.current.data).toBeUndefined()
  })

  it('loads the groups once enabled: initial load first, then data', async () => {
    const { calls } = stubFetch(() => json(body))
    const { result } = renderHook(() => useSkillsByAgent(true), { wrapper: queryWrapper(createTestClient()) })
    expect(result.current.isInitialLoad).toBe(true)
    await waitFor(() => expect(result.current.data?.total).toBe(1))
    expect(result.current.isInitialLoad).toBe(false)
    expect(result.current.isRefreshing).toBe(false)
    expect(calls.map((c) => c.path)).toEqual(['/portal/skills/by-agent'])
  })

  it('exposes the error', async () => {
    stubFetch(() => json({ message: 'Сбой' }, 500))
    const { result } = renderHook(() => useSkillsByAgent(true), { wrapper: queryWrapper(createTestClient()) })
    await waitFor(() => expect(result.current.error).toBeTruthy())
    expect(result.current.isInitialLoad).toBe(false)
  })

  it('reports isRefreshing during a refetch with data on screen', async () => {
    let release: () => void = () => undefined
    let n = 0
    stubFetch(async () => {
      n += 1
      if (n > 1) await new Promise<void>((r) => (release = r))
      return json(body)
    })
    const { result } = renderHook(() => useSkillsByAgent(true), { wrapper: queryWrapper(createTestClient()) })
    await waitFor(() => expect(result.current.data).toBeTruthy())
    void result.current.refetch()
    await waitFor(() => expect(result.current.isRefreshing).toBe(true))
    expect(result.current.isInitialLoad).toBe(false)
    release()
    await waitFor(() => expect(result.current.isRefreshing).toBe(false))
  })
})
