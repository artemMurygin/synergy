import type { CatalogOffersPort } from '@synergy/ui-kit'
import { useMemo } from 'react'
import { loadCatalogOffers } from '@/shared/catalog-api'

/** Port of prices and documents for the chat widgets: `GET /catalog/records/:id/offers` with the bearer token. */
export function useCatalogOffersPort(): CatalogOffersPort {
  return useMemo<CatalogOffersPort>(() => ({ load: loadCatalogOffers }), [])
}
