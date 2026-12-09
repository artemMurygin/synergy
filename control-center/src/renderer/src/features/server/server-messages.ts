import type { ChangeServerResult } from '../../../../preload/server-bridge'

export type ServerErrorCode = Extract<ChangeServerResult, { ok: false }>['code']

export function serverErrorText(code: ServerErrorCode, status?: number): string {
  switch (code) {
    case 'INVALID_URL':
      return 'Адрес должен начинаться с http:// или https://'
    case 'SERVER_ERROR':
      return status === undefined ? 'Сервер ответил ошибкой' : `Сервер ответил ошибкой ${String(status)}`
    case 'UNREACHABLE':
      return 'Не удалось подключиться к серверу'
  }
}
