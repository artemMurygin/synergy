import { AuthService } from './application/auth-service'
import type { TokenVaultPort } from './application/token-vault.port'
import { AuthApiClient, type FetchPort } from './infrastructure/auth-api-client'

interface AuthServiceOptions {
  getBaseUrl: () => string
  fetchFn: FetchPort
  vault: TokenVaultPort
}

export function createAuthService({ getBaseUrl, fetchFn, vault }: AuthServiceOptions): AuthService {
  return new AuthService({ api: new AuthApiClient(getBaseUrl, fetchFn), vault })
}
