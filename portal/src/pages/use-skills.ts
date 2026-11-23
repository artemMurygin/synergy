import { keepPreviousData, useQueries, useQuery } from '@tanstack/react-query'
import { skillsByAgentQuery, skillsQuery, type SkillCounts } from '@/features/skills'
import { skillStatusSchema, type SkillStatus } from '@/lib/schemas'

/** Skills filtered by status; the previous list stays on screen while a new filter loads. */
export function useSkills(filter: SkillStatus | undefined, page: number, enabled = true) {
  return useQuery({ ...skillsQuery(filter, page), placeholderData: keepPreviousData, enabled })
}

/** Totals for the status chips and summary tiles: the total of each status-filtered first page (and of the unfiltered one). */
export function useSkillCounts(enabled = true): SkillCounts | undefined {
  const results = useQueries({ queries: [undefined, ...skillStatusSchema.options].map((s) => ({ ...skillsQuery(s, 0), enabled })) })
  if (results.some((r) => !r.data)) return undefined
  const [all, ...rest] = results.map((r) => r.data?.total ?? 0)
  return {
    total: all ?? 0,
    byStatus: Object.fromEntries(skillStatusSchema.options.map((s, i) => [s, rest[i] ?? 0])) as Record<SkillStatus, number>
  }
}

/** Every skill grouped by agent for the "По агентам" view; nothing is requested while the view is off. */
export function useSkillsByAgent(enabled: boolean) {
  const query = useQuery({ ...skillsByAgentQuery(), enabled })
  return { ...query, isInitialLoad: enabled && query.isPending, isRefreshing: query.isFetching && !query.isPending }
}
