import { BackendUrl } from './backend-endpoint/domain/backend-url'

const DEFAULT_BACKEND_URL = 'https://api-kd-ai-agents.synergy.ru'

export type BackendUrlSource = 'stored' | 'env' | 'default'

// Priority: stored -> env (CC_BACKEND_URL) -> default; invalid sources are skipped. Never throws.
export function resolveBackendUrl(input: {
  stored: string | null
  env: string | undefined
}): { url: BackendUrl; source: BackendUrlSource } {
  if (input.stored !== null) {
    const url = BackendUrl.parse(input.stored)
    if (url) return { url, source: 'stored' }
    console.warn('Stored backend URL is invalid, ignoring it')
  }
  if (input.env !== undefined && input.env.trim() !== '') {
    const url = BackendUrl.parse(input.env)
    if (url) return { url, source: 'env' }
    console.warn('CC_BACKEND_URL is invalid, ignoring it')
  }
  return { url: BackendUrl.parse(DEFAULT_BACKEND_URL) as BackendUrl, source: 'default' }
}

// Featurer portal base URL from CC_PORTAL_URL, without trailing slashes; null when unset or unusable
export function getPortalUrl(): string | null {
  const raw = process.env['CC_PORTAL_URL']?.trim()
  if (!raw) return null
  try {
    const url = new URL(raw)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
  } catch {
    return null
  }
  return raw.replace(/\/+$/, '')
}
