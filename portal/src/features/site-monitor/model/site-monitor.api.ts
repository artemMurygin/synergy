import type { z } from 'zod'
import { authorizedRequest } from '@/features/auth'
import {
  SITE_MONITOR_CARD_NOT_FOUND,
  SITE_MONITOR_RUN_NOT_FOUND,
  normalizeSiteMonitorError,
  type NotFoundCode
} from './site-monitor.errors'
import {
  addedPagesResponseSchema,
  cardsPageSchema,
  changeCardSchema,
  reliabilityReportSchema,
  removedPagesResponseSchema,
  reportOverviewSchema,
  runsPageSchema,
  type AddedPagesResponse,
  type CardsPage,
  type ChangeCard,
  type ReliabilityReport,
  type RemovedPagesResponse,
  type ReportOverview,
  type RunsPage
} from './site-monitor.schema'

export interface RunsParams {
  limit?: number
  before?: string | null
}

export interface CardsFilters {
  tags?: readonly string[]
  substantive?: boolean
  section?: string | null
  q?: string
  page?: number
  pageSize?: number
}

export interface AddedFilters {
  section?: string | null
  q?: string
}

export interface RemovedFilters extends AddedFilters {
  reason?: string | null
}

type QueryValue = string | number | boolean | null | undefined | readonly string[]

/** Builds `?a=1&tags=x&tags=y`; empty, null, false and zero-length values are left out. */
function buildQuery(params: Record<string, QueryValue>): string {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === false || value === '') continue
    if (Array.isArray(value)) {
      for (const item of value as readonly string[]) if (item !== '') search.append(key, item)
    } else {
      search.append(key, String(value))
    }
  }
  const qs = search.toString()
  return qs ? `?${qs}` : ''
}

async function get<T>(path: string, schema: z.ZodType<T>, notFound: NotFoundCode): Promise<T> {
  try {
    return await authorizedRequest<T>(path, { schema })
  } catch (error) {
    throw normalizeSiteMonitorError(error, notFound)
  }
}

const runPath = (date: string) => `/site-monitor/runs/${encodeURIComponent(date)}`

export function getRuns(params: RunsParams): Promise<RunsPage> {
  return get<RunsPage>(`/site-monitor/runs${buildQuery({ limit: params.limit, before: params.before })}`, runsPageSchema, SITE_MONITOR_RUN_NOT_FOUND)
}

export function getReport(date: string): Promise<ReportOverview> {
  return get<ReportOverview>(runPath(date), reportOverviewSchema, SITE_MONITOR_RUN_NOT_FOUND)
}

export function getCards(date: string, filters: CardsFilters): Promise<CardsPage> {
  const qs = buildQuery({
    tags: filters.tags,
    substantive: filters.substantive,
    section: filters.section,
    q: filters.q,
    page: filters.page,
    pageSize: filters.pageSize
  })
  return get<CardsPage>(`${runPath(date)}/cards${qs}`, cardsPageSchema, SITE_MONITOR_RUN_NOT_FOUND)
}

export function getCard(date: string, cardId: string): Promise<ChangeCard> {
  return get<ChangeCard>(`${runPath(date)}/cards/${encodeURIComponent(cardId)}`, changeCardSchema, SITE_MONITOR_CARD_NOT_FOUND)
}

export function getPagesAdded(date: string, filters: AddedFilters): Promise<AddedPagesResponse> {
  const qs = buildQuery({ section: filters.section, q: filters.q })
  return get<AddedPagesResponse>(`${runPath(date)}/pages-added${qs}`, addedPagesResponseSchema, SITE_MONITOR_RUN_NOT_FOUND)
}

export function getPagesRemoved(date: string, filters: RemovedFilters): Promise<RemovedPagesResponse> {
  const qs = buildQuery({ section: filters.section, q: filters.q, reason: filters.reason })
  return get<RemovedPagesResponse>(`${runPath(date)}/pages-removed${qs}`, removedPagesResponseSchema, SITE_MONITOR_RUN_NOT_FOUND)
}

export function getReliability(date: string): Promise<ReliabilityReport> {
  return get<ReliabilityReport>(`${runPath(date)}/reliability`, reliabilityReportSchema, SITE_MONITOR_RUN_NOT_FOUND)
}
