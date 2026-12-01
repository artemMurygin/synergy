import { CatalogOffersError, type CatalogOffers, type CatalogOffersPort } from '@synergy/ui-kit'
import { z } from 'zod'
import { errorCode, errorMessage, fetchBackend } from '@/lib/backend/client'
import { BackendError } from '@/lib/backend/errors'

const money = z.number().nullable()
const text = z.string().nullable()

const document = z.object({
  kind: z.string(),
  title: z.string(),
  note: text,
  // Only http and https links are clickable; anything else is a broken response
  url: z
    .string()
    .refine((value) => /^https?:\/\//i.test(value))
    .nullable()
})

const common = {
  sourceId: z.string(),
  title: z.string(),
  priceRange: z
    .object({ min: z.number(), max: z.number(), period: z.enum(['first_year', 'course']) })
    .nullable(),
  documents: z.array(document)
}

const programOffer = z.object({
  studyFormat: text,
  admissionBase: text,
  tariff: z.null(),
  duration: text,
  hours: z.null(),
  notes: text,
  prices: z.array(z.object({ kind: z.enum(['standard', 'guarantee']), firstYear: money, nextYears: money }))
})

const courseOffer = z.object({
  studyFormat: text,
  tariff: text,
  hours: z.union([z.number(), z.string()]).nullable(),
  duration: text,
  notes: text,
  prices: z.array(z.object({ kind: z.enum(['full', 'installment', 'lump_sum']), amount: money }))
})

const offersSchema = z.discriminatedUnion('kind', [
  z.object({ ...common, kind: z.literal('program'), offers: z.array(programOffer) }),
  z.object({ ...common, kind: z.literal('course'), offers: z.array(courseOffer) })
])

function isAbort(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError'
}

// The port is stateless: one object for the whole app, so the hook returns a stable value
const port: CatalogOffersPort = {
  async load(sourceId, { signal }): Promise<CatalogOffers> {
    let response: Response
    try {
      response = await fetchBackend(`/catalog/records/${encodeURIComponent(sourceId)}/offers`, { signal })
    } catch (error) {
      if (isAbort(error)) throw error
      // fetchBackend turns every failure into BackendError: a cancelled request is not a failed one
      if (signal.aborted) throw new DOMException('Aborted', 'AbortError')
      if (error instanceof BackendError) throw new CatalogOffersError(error.message, { cause: error })
      throw error
    }
    if (!response.ok) {
      const code = await errorCode(response)
      throw new CatalogOffersError(await errorMessage(response), {
        status: response.status,
        ...(code === null ? {} : { code })
      })
    }
    let body: unknown
    try {
      body = await response.json()
    } catch (error) {
      if (signal.aborted) throw new DOMException('Aborted', 'AbortError')
      throw new CatalogOffersError('Сервер вернул непонятный ответ', { cause: error })
    }
    const parsed = offersSchema.safeParse(body)
    if (!parsed.success) throw new CatalogOffersError('Сервер вернул непонятный ответ', { cause: parsed.error })
    return parsed.data
  }
}

/** Prices and documents of a catalog record: `GET /catalog/records/:sourceId/offers` over the backend client. */
export function useCatalogOffersPort(): CatalogOffersPort {
  return port
}
