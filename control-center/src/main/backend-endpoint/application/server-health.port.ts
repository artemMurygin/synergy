export type ServerHealthResult =
  | { ok: true }
  | { ok: false; code: 'UNREACHABLE' }
  | { ok: false; code: 'SERVER_ERROR'; status: number }

export interface ServerHealthPort {
  check(url: string): Promise<ServerHealthResult>
}
