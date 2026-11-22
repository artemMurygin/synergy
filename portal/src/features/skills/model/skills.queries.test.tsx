import { act, renderHook, waitFor } from '@testing-library/react'
import { QueryObserver } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useSessionStore } from '@/features/auth'
import { agentFixture, createTestClient, json, page, queryWrapper, skillFixture, stubFetch } from '@/test/helpers'
import { agentsQuery } from './catalog.queries'
import { ApiError } from '@/lib/errors'
import employeeDetail from '@/test/contract/skill-detail-employee-response.json'
import byAgent from '@/test/contract/skills-by-agent-response.json'
import { skillDetailQuery, skillsByAgentQuery, skillsQuery } from './skills.queries'
import { reloadSkillViews, useChangeSkillStatus } from './use-change-skill-status'
import { useArchiveSkill } from './use-archive-skill'

beforeEach(() => {
  useSessionStore.setState(useSessionStore.getInitialState())
  useSessionStore.getState().signIn('tok', { id: 'u1', login: 'dev', mustChangePassword: false, roles: ['developer'], fullName: 'dev', lastName: null, firstName: null, middleName: null, position: null, department: null })
})
afterEach(() => vi.unstubAllGlobals())

describe('skillsQuery', () => {
  it('keys differ by filter and page', () => {
    expect(skillsQuery('planned', 0).queryKey).not.toEqual(skillsQuery('in_dev', 0).queryKey)
    expect(skillsQuery(undefined, 0).queryKey).not.toEqual(skillsQuery(undefined, 1).queryKey)
  })

  it('loads the filtered page', async () => {
    const { calls } = stubFetch(() => json(page([skillFixture])))
    const data = await createTestClient().fetchQuery(skillsQuery('planned', 0))
    expect(data.items).toHaveLength(1)
    expect(new URLSearchParams(calls[0]?.search).get('status')).toBe('planned')
  })
})

describe('skillDetailQuery', () => {
  it('key is nested in the skills key and differs by id', () => {
    expect(skillDetailQuery('s1').queryKey).toEqual(['skills', 'detail', 's1'])
    expect(skillDetailQuery('s1').queryKey).not.toEqual(skillDetailQuery('s2').queryKey)
  })

  it('does not retry 404 and 400, retries others up to a limit', () => {
    const retry = skillDetailQuery('s1').retry as (count: number, error: unknown) => boolean
    expect(retry(0, new ApiError('not_found', 'x', 404))).toBe(false)
    expect(retry(0, new ApiError('bad_request', 'x', 400))).toBe(false)
    expect(retry(0, new ApiError('unexpected', 'x', 500))).toBe(true)
    expect(retry(5, new ApiError('unexpected', 'x', 500))).toBe(false)
  })

  it('loads the detail', async () => {
    const { calls } = stubFetch(() => json(employeeDetail))
    const data = await createTestClient().fetchQuery(skillDetailQuery('s1'))
    expect(calls[0]?.path).toBe('/portal/skills/s1')
    expect(data.requests).toBeNull()
  })
})

describe('skillsByAgentQuery', () => {
  it('has the by-agent key under the skills key and loads groups', async () => {
    expect(skillsByAgentQuery().queryKey).toEqual(['skills', 'by-agent'])
    stubFetch(() => json(byAgent))
    const data = await createTestClient().fetchQuery(skillsByAgentQuery())
    expect(data.groups.length).toBeGreaterThan(0)
  })
})

describe('agentsQuery', () => {
  it('loads agents with products', async () => {
    stubFetch(() => json([agentFixture]))
    expect(await createTestClient().fetchQuery(agentsQuery())).toEqual([agentFixture])
  })
})

describe('useChangeSkillStatus', () => {
  it('returns the updated skill and invalidates the skills lists', async () => {
    stubFetch(() => json({ ...skillFixture, status: 'in_dev' }))
    const client = createTestClient()
    const spy = vi.spyOn(client, 'invalidateQueries')
    const { result } = renderHook(() => useChangeSkillStatus(), { wrapper: queryWrapper(client) })
    await act(async () => {
      await result.current.mutateAsync({ skillId: 's1', to: 'in_dev' })
    })
    await waitFor(() => expect(result.current.data?.status).toBe('in_dev'))
    expect(spy).toHaveBeenCalledWith(expect.objectContaining({ queryKey: ['skills'] }))
  })

  it('on 409 refreshes the skills and exposes the conflict message', async () => {
    stubFetch(() => json({ message: 'conflict' }, 409))
    const client = createTestClient()
    const spy = vi.spyOn(client, 'invalidateQueries')
    const { result } = renderHook(() => useChangeSkillStatus(), { wrapper: queryWrapper(client) })
    act(() => result.current.mutate({ skillId: 's1', to: 'in_dev' }))
    await waitFor(() => expect(result.current.isError).toBe(true))
    expect(result.current.error).toMatchObject({ kind: 'conflict' })
    expect(spy).toHaveBeenCalledWith(expect.objectContaining({ queryKey: ['skills'] }))
  })
})

describe('reloadSkillViews', () => {
  it('marks the detail and by-agent queries stale', async () => {
    const client = createTestClient()
    client.setQueryData(skillDetailQuery('s1').queryKey, { ...skillFixture, requests: null })
    client.setQueryData(skillsByAgentQuery().queryKey, { groups: [], total: 0 })
    await reloadSkillViews(client)
    expect(client.getQueryState(skillDetailQuery('s1').queryKey)?.isInvalidated).toBe(true)
    expect(client.getQueryState(skillsByAgentQuery().queryKey)?.isInvalidated).toBe(true)
  })
})

describe('useChangeSkillStatus: detail and by-agent', () => {
  it('after a status change the detail and by-agent are stale', async () => {
    stubFetch(() => json({ ...skillFixture, status: 'in_dev' }))
    const client = createTestClient()
    client.setQueryData(skillDetailQuery('s1').queryKey, { ...skillFixture, requests: null })
    client.setQueryData(skillsByAgentQuery().queryKey, { groups: [], total: 0 })
    const { result } = renderHook(() => useChangeSkillStatus(), { wrapper: queryWrapper(client) })
    await act(async () => {
      await result.current.mutateAsync({ skillId: 's1', to: 'in_dev' })
    })
    expect(client.getQueryState(skillDetailQuery('s1').queryKey)?.isInvalidated).toBe(true)
    expect(client.getQueryState(skillsByAgentQuery().queryKey)?.isInvalidated).toBe(true)
  })
})

describe('useArchiveSkill', () => {
  it('removes the detail from the cache, calls onArchived, and does not refetch the detail', async () => {
    const { calls } = stubFetch((call) => (call.method === 'POST' ? json({ ...skillFixture, archivedAt: '2026-11-03T09:00:00.000Z' }) : json({ message: 'nf' }, 404)))
    const client = createTestClient()
    const detailKey = skillDetailQuery('s1').queryKey
    client.setQueryData(detailKey, { ...skillFixture, requests: null })
    // an active observer of the detail, as the open panel has
    const unsubscribe = new QueryObserver(client, skillDetailQuery('s1')).subscribe(() => undefined)
    const seenOnArchived: boolean[] = []
    const onArchived = vi.fn(() => seenOnArchived.push(client.getQueryData(detailKey) === undefined))
    const { result } = renderHook(() => useArchiveSkill({ onArchived }), { wrapper: queryWrapper(client) })
    calls.length = 0 // the observer's own mount fetch is not under test
    await act(async () => {
      await result.current.mutateAsync('s1')
    })
    unsubscribe()
    expect(onArchived).toHaveBeenCalledTimes(1)
    expect(seenOnArchived).toEqual([true])
    expect(client.getQueryData(detailKey)).toBeUndefined()
    expect(calls.filter((c) => c.method === 'GET' && c.path === '/portal/skills/s1')).toHaveLength(0)
  })
})
