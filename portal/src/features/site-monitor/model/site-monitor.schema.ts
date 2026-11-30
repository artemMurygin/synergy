import { z } from 'zod'

const countSchema = z.number().int().nonnegative()

export const runSummarySchema = z.object({
  date: z.string(),
  oldDate: z.string().nullable(),
  pagesChecked: countSchema,
  added: countSchema,
  removed: countSchema,
  changed: countSchema,
  cards: countSchema,
  reliabilityIssues: countSchema,
  publishedAt: z.string()
})
export type RunSummary = z.infer<typeof runSummarySchema>

export const runsPageSchema = z.object({
  items: z.array(runSummarySchema),
  nextBefore: z.string().nullable()
})
export type RunsPage = z.infer<typeof runsPageSchema>

export const summarySourceSchema = z.enum(['model', 'template', 'none'])
export type SummarySource = z.infer<typeof summarySourceSchema>

export const reportOverviewSchema = z.object({
  runId: z.string(),
  date: z.string(),
  oldDate: z.string().nullable(),
  pagesChecked: countSchema,
  publishedAt: z.string(),
  tabs: z.object({
    changed: z.object({ pages: countSchema, cards: countSchema }),
    added: countSchema,
    removed: countSchema,
    reliability: countSchema
  }),
  tags: z.array(z.object({ tag: z.string(), cards: countSchema })),
  sections: z.array(z.object({ section: z.string(), changedCards: countSchema, added: countSchema, removed: countSchema })),
  descriptions: z.object({ model: countSchema, template: countSchema, none: countSchema })
})
export type ReportOverview = z.infer<typeof reportOverviewSchema>

export const cardListItemSchema = z.object({
  id: z.string(),
  title: z.string(),
  url: z.string(),
  pagesCount: countSchema,
  section: z.string(),
  tag: z.string(),
  summary: z.string().nullable(),
  summarySource: summarySourceSchema,
  changesCount: countSchema,
  shotsCount: countSchema
})
export type CardListItem = z.infer<typeof cardListItemSchema>

export const cardsPageSchema = z.object({
  items: z.array(cardListItemSchema),
  total: countSchema,
  totalAll: countSchema,
  page: z.number().int().positive(),
  pageSize: z.number().int().positive()
})
export type CardsPage = z.infer<typeof cardsPageSchema>

/** A signed shot link, an unavailability reason, or no shot at all. */
export const blockShotSchema = z
  .union([z.object({ url: z.string(), expiresAt: z.string() }), z.object({ unavailable: z.string() })])
  .nullable()
export type BlockShot = z.infer<typeof blockShotSchema>

const imageRefSchema = z.object({ src: z.string(), alt: z.string() })
const imageSideSchema = z.union([z.array(imageRefSchema), countSchema])

const linkRefSchema = z.object({ text: z.string(), href: z.string() })

export const changeBlockSchema = z.object({
  key: z.string(),
  kind: z.enum(['changed', 'added', 'removed']),
  title: z.string(),
  heading: z.string().nullable(),
  label: z.string().nullable(),
  text: z
    .object({
      removedLines: z.array(z.string()),
      addedLines: z.array(z.string()),
      removedTotal: countSchema,
      addedTotal: countSchema
    })
    .nullable(),
  lines: countSchema.nullable(),
  preview: z.string().nullable(),
  links: z
    .object({
      pairs: z.array(z.object({ text: z.string(), old: z.string(), new: z.string() })),
      removed: z.array(linkRefSchema),
      added: z.array(linkRefSchema)
    })
    .nullable(),
  // changed blocks: {removed, added} with image lists (a bare count per side is tolerated);
  // added/removed blocks: a bare count
  images: z.union([z.object({ removed: imageSideSchema, added: imageSideSchema }), countSchema]).nullable(),
  shots: z.object({ old: blockShotSchema, new: blockShotSchema })
})
export type ChangeBlock = z.infer<typeof changeBlockSchema>

export const changeCardSchema = cardListItemSchema.extend({
  pages: z.array(z.object({ url: z.string(), title: z.string() })),
  meta: z.array(z.object({ field: z.string(), old: z.string().nullable(), new: z.string().nullable() })),
  outside: z.record(z.string(), z.unknown()).nullable(),
  blocks: z.array(changeBlockSchema)
})
export type ChangeCard = z.infer<typeof changeCardSchema>

const sectionCountSchema = z.object({ section: z.string(), count: countSchema })

export const addedPagesResponseSchema = z.object({
  items: z.array(
    z.object({
      url: z.string(),
      title: z.string().nullable(),
      section: z.string(),
      lastmod: z.string().nullable(),
      preview: z.string().nullable()
    })
  ),
  sections: z.array(sectionCountSchema)
})
export type AddedPagesResponse = z.infer<typeof addedPagesResponseSchema>

export const removedPagesResponseSchema = z.object({
  items: z.array(z.object({ url: z.string(), title: z.string().nullable(), section: z.string(), reason: z.string() })),
  sections: z.array(sectionCountSchema),
  reasons: z.array(z.object({ reason: z.string(), count: countSchema }))
})
export type RemovedPagesResponse = z.infer<typeof removedPagesResponseSchema>

export const reliabilityReportSchema = z.object({
  notDownloaded: z.array(
    z.object({ url: z.string(), title: z.string().nullable(), result: z.string().nullable(), httpStatus: z.number().int().nullable() })
  ),
  doubtful: z.array(
    z.object({ url: z.string(), title: z.string().nullable(), reasons: z.array(z.object({ code: z.string(), text: z.string() })) })
  ),
  sharedFiltered: z.object({ appeared: countSchema, disappeared: countSchema, pagesTotal: countSchema }),
  ignoredByRules: countSchema,
  descriptions: z.object({ model: countSchema, template: countSchema, none: countSchema })
})
export type ReliabilityReport = z.infer<typeof reliabilityReportSchema>

export const reportTabSchema = z.enum(['changed', 'added', 'removed', 'reliability'])
export type ReportTab = z.infer<typeof reportTabSchema>

export interface ReportParams {
  tab: ReportTab
  tags: string[]
  substantive: boolean
  section: string | null
  q: string
  reason: string | null
  card: string | null
}
