/** Ответ `GET /catalog/records/:sourceId/offers` (design D1). */
export type PriceRange = { min: number; max: number; period: 'first_year' | 'course' }

export type CatalogDocument = {
  kind: string
  title: string
  note: string | null
  /** Только http/https; `null` — документ без ссылки (показывается текстом). */
  url: string | null
}

export type ProgramPrice = { kind: 'standard' | 'guarantee'; firstYear: number | null; nextYears: number | null }
export type CoursePrice = { kind: 'full' | 'installment' | 'lump_sum'; amount: number | null }

export type ProgramOffer = {
  studyFormat: string | null
  admissionBase: string | null
  tariff: null
  duration: string | null
  hours: null
  notes: string | null
  prices: ProgramPrice[]
}

export type CourseOffer = {
  studyFormat: string | null
  tariff: string | null
  hours: number | string | null
  duration: string | null
  notes: string | null
  prices: CoursePrice[]
}

type OffersCommon = {
  sourceId: string
  title: string
  priceRange: PriceRange | null
  documents: CatalogDocument[]
}

export type ProgramOffers = OffersCommon & { kind: 'program'; offers: ProgramOffer[] }
export type CourseOffers = OffersCommon & { kind: 'course'; offers: CourseOffer[] }
export type CatalogOffers = ProgramOffers | CourseOffers

export type OffersTab = 'prices' | 'documents'

export type CatalogOffersPort = {
  load: (sourceId: string, options: { signal: AbortSignal }) => Promise<CatalogOffers>
}

/** Ошибка загрузки цен и документов; реализует порт приложения (HTTP-код и код backend). */
export class CatalogOffersError extends Error {
  readonly code: string | undefined
  readonly status: number | undefined

  constructor(message: string, options: { code?: string; status?: number; cause?: unknown } = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause })
    this.name = 'CatalogOffersError'
    this.code = options.code
    this.status = options.status
  }
}
