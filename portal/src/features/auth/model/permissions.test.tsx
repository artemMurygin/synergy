import { act, renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import type { Profile } from '@/lib/schemas'
import { usePermissions } from './permissions'
import { useSessionStore } from './session.store'

const base: Profile = { id: 'u1', login: 'ivan', mustChangePassword: false, roles: [], fullName: 'ivan', lastName: null, firstName: null, middleName: null, position: null, department: null }

beforeEach(() => useSessionStore.setState(useSessionStore.getInitialState()))

describe('usePermissions', () => {
  it('denies everything without a session', () => {
    const { result } = renderHook(() => usePermissions())
    expect(result.current.can('tasks.read')).toBe(false)
    expect(result.current.scopeOf('tasks.read')).toBeUndefined()
  })

  it('denies everything when the profile has no permissions', () => {
    useSessionStore.getState().signIn('t', base)
    const { result } = renderHook(() => usePermissions())
    expect(result.current.can('tasks.create')).toBe(false)
  })

  it('can() is true for granted permissions, scopeOf() returns the scope', () => {
    useSessionStore.getState().signIn('t', {
      ...base,
      permissions: [{ permission: 'tasks.read', scope: 'subordinates' }, { permission: 'tasks.create', scope: undefined }]
    })
    const { result } = renderHook(() => usePermissions())
    expect(result.current.can('tasks.read')).toBe(true)
    expect(result.current.scopeOf('tasks.read')).toBe('subordinates')
    expect(result.current.can('tasks.create')).toBe(true)
    expect(result.current.scopeOf('tasks.create')).toBeUndefined()
    expect(result.current.can('tasks.delete')).toBe(false)
  })

  it('follows the profile when permissions change', () => {
    useSessionStore.getState().signIn('t', { ...base, permissions: [{ permission: 'tasks.read', scope: 'own' }] })
    const { result } = renderHook(() => usePermissions())
    expect(result.current.can('tasks.update')).toBe(false)
    act(() => useSessionStore.getState().setProfile({ ...base, permissions: [{ permission: 'tasks.update', scope: 'all' }] }))
    expect(result.current.can('tasks.update')).toBe(true)
    expect(result.current.can('tasks.read')).toBe(false)
  })
})
