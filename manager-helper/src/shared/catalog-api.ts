import { CatalogOffersError } from '@synergy/ui-kit'
import type { CatalogOffers } from '@synergy/ui-kit'
import { z } from 'zod'
import { isRecord } from './api'
import { authFetch } from './auth/auth-fetch'
import { withClientApp } from './client-app'
import { getBackendUrl } from './settings'

const UNREACHABLE = 'Не удалось связаться с сервером. Он запущен?'
const UNEXPECTED = 'Сервер вернул ответ в неожиданном формате'

const link = z.string().refine((url) => /^https?:\/\//i.test(url))

const DocumentSchema = z.object({
  kind: z.string(),
  title: z.string(),
  note: z.string().nullable(),
  url: link.nullable(),
})

const common = {
  sourceId: z.string(),
  title: z.string(),
  priceRange: z
    .object({ min: z.number(), max: z.number(), period: z.enum(['first_year', 'course']) })
    .nullable(),
  documents: z.array(DocumentSchema),
}

const ProgramOffersSchema = z.object({
  ...common,
  kind: z.literal('program'),
  offers: z.array(
    z.object({
      studyFormat: z.string().nullable(),
      admissionBase: z.string().nullable(),
      tariff: z.null(),
      duration: z.string().nullable(),
      hours: z.null(),
      notes: z.string().nullable(),
      prices: z.array(
        z.object({
          kind: z.enum(['standard', 'guarantee']),
          firstYear: z.number().nullable(),
          nextYears: z.number().nullable(),
        }),
      ),
    }),
  ),
})

const CourseOffersSchema = z.object({
  ...common,
  kind: z.literal('course'),
  offers: z.array(
    z.object({
      studyFormat: z.string().nullable(),
      tariff: z.string().nullable(),
      hours: z.union([z.number(), z.string()]).nullable(),
      duration: z.string().nullable(),
      notes: z.string().nullable(),
      prices: z.array(
        z.object({
          kind: z.enum(['full', 'installment', 'lump_sum']),
          amount: z.number().nullable(),
        }),
      ),
    }),
  ),
})

const OffersSchema = z.discriminatedUnion('kind', [ProgramOffersSchema, CourseOffersSchema])

async function failure(response: Response): Promise<CatalogOffersError> {
  let code: string | undefined
  let message = `Сервер ответил ошибкой ${String(response.status)}`
  try {
    const body: unknown = await response.json()
    if (isRecord(body)) {
      if (typeof body.code === 'string') code = body.code
      if (typeof body.message === 'string') message = body.message
    }
  } catch {
    // the body is not JSON: the status line stays
  }
  return new CatalogOffersError(message, { code, status: response.status })
}

/** Prices and documents of one catalog record: `GET /catalog/records/:sourceId/offers`, checked at the boundary. */
export async function loadCatalogOffers(
  sourceId: string,
  options: { signal: AbortSignal },
): Promise<CatalogOffers> {
  const baseUrl = await getBackendUrl()
  let response: Response
  try {
    response = await authFetch(
      `${baseUrl}/catalog/records/${encodeURIComponent(sourceId)}/offers`,
      withClientApp({ signal: options.signal }),
    )
  } catch (error) {
    if (options.signal.aborted || (error instanceof DOMException && error.name === 'AbortError'))
      throw error
    throw new CatalogOffersError(UNREACHABLE, { cause: error })
  }
  if (!response.ok) throw await failure(response)
  let body: unknown
  try {
    body = await response.json()
  } catch (error) {
    throw new CatalogOffersError(UNEXPECTED, { status: response.status, cause: error })
  }
  const parsed = OffersSchema.safeParse(body)
  if (!parsed.success)
    throw new CatalogOffersError(UNEXPECTED, { status: response.status, cause: parsed.error })
  return parsed.data
}
