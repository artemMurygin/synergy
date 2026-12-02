import { describe, expect, it } from 'vitest'
import { nameOf, userNameOf } from './types'
import { initialsOf } from './UserAvatar'

describe('отображаемое имя пользователя', () => {
  it('показывает полное имя вместо логина', () => {
    expect(nameOf({ id: 'u1', login: 'user10', fullName: 'Петрова Анна' })).toBe('Петрова Анна')
    expect(userNameOf({ id: 'u1', login: 'user10', fullName: 'Петрова Анна' })).toBe('Петрова Анна')
  })

  it('без полного имени показывает логин', () => {
    expect(nameOf({ id: 'u1', login: 'user10' })).toBe('user10')
    expect(userNameOf({ id: 'u1', login: 'user10', fullName: ' ' })).toBe('user10')
  })

  it('различает неактивного и неназначенного', () => {
    expect(nameOf({ id: 'u1', login: null, fullName: null })).toBe('Неактивный пользователь')
    expect(nameOf(null)).toBe('Не назначен')
  })

  it('строит инициалы по имени и по логину', () => {
    expect(initialsOf('Петрова Анна Сергеевна')).toBe('ПА')
    expect(initialsOf('maria')).toBe('MA')
    expect(initialsOf(null)).toBe('—')
  })
})
