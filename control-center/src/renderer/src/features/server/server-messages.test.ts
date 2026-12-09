import { describe, expect, it } from 'vitest'
import { serverErrorText } from './server-messages'

describe('serverErrorText', () => {
  it('INVALID_URL', () => {
    expect(serverErrorText('INVALID_URL')).toBe('Адрес должен начинаться с http:// или https://')
  })
  it('SERVER_ERROR includes the status', () => {
    expect(serverErrorText('SERVER_ERROR', 503)).toBe('Сервер ответил ошибкой 503')
  })
  it('UNREACHABLE', () => {
    expect(serverErrorText('UNREACHABLE')).toBe('Не удалось подключиться к серверу')
  })
  it('STORAGE_ERROR', () => {
    expect(serverErrorText('STORAGE_ERROR')).toBe('Не удалось сохранить адрес сервера')
  })
  it('SERVER_ERROR without a status falls back to a generic text', () => {
    expect(serverErrorText('SERVER_ERROR')).toBe('Сервер ответил ошибкой')
  })
})
