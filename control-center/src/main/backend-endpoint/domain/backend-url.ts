// Backend base URL: trimmed, no trailing slashes, http/https only
export class BackendUrl {
  private constructor(readonly value: string) {}

  static parse(raw: string): BackendUrl | null {
    const trimmed = raw.trim().replace(/\/+$/, '')
    if (!trimmed) return null
    try {
      const url = new URL(trimmed)
      if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
    } catch {
      return null
    }
    return new BackendUrl(trimmed)
  }
}
