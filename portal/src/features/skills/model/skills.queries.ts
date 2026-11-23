import { queryOptions } from '@tanstack/react-query'
import type { SkillStatus } from '@/lib/schemas'
import { SKILLS_KEY } from '@/lib/query-keys'
import { ApiError } from '@/lib/errors'
import { getSkill, listSkills, listSkillsByAgent } from './skills.api'

export function skillsQuery(filter: SkillStatus | undefined, page: number) {
  return queryOptions({
    queryKey: [...SKILLS_KEY, filter ?? 'all', page],
    queryFn: () => listSkills(filter, page),
    refetchOnMount: 'always'
  })
}

const MAX_RETRIES = 3

export function skillDetailQuery(id: string) {
  return queryOptions({
    queryKey: [...SKILLS_KEY, 'detail', id],
    queryFn: () => getSkill(id),
    // a missing/archived skill or a malformed id will not appear on retry
    retry: (failureCount, error) =>
      !(error instanceof ApiError && (error.status === 404 || error.status === 400)) && failureCount < MAX_RETRIES
  })
}

export function skillsByAgentQuery() {
  return queryOptions({
    queryKey: [...SKILLS_KEY, 'by-agent'],
    queryFn: listSkillsByAgent,
    refetchOnMount: 'always'
  })
}
