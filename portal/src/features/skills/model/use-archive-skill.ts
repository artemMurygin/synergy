import { useMutation, useQueryClient, type UseMutationResult } from '@tanstack/react-query'
import type { ApiError } from '@/lib/errors'
import type { Skill } from '@/lib/schemas'
import { SKILLS_KEY } from '@/lib/query-keys'
import { archiveSkill } from './skills.api'
import type { SkillsPage } from './skills.api'
import { reloadSkillViews } from './use-change-skill-status'

export interface UseArchiveSkillOptions {
  /** Called right after the skill detail is dropped from the cache (the open panel closes here). */
  onArchived?: (skill: Skill) => void
}

const isSkillsPage = (value: unknown): value is SkillsPage => Array.isArray((value as SkillsPage | undefined)?.items)

/**
 * Archives a skill: the detail leaves the cache first (no refetch ending in 404), the panel is closed via `onArchived`,
 * the skill leaves the cached lists, then skills, catalog and archive are reloaded.
 */
export function useArchiveSkill({ onArchived }: UseArchiveSkillOptions = {}): UseMutationResult<Skill, ApiError, string> {
  const client = useQueryClient()
  return useMutation<Skill, ApiError, string>({
    mutationFn: archiveSkill,
    onSuccess: (archived) => {
      client.removeQueries({ queryKey: [...SKILLS_KEY, 'detail', archived.id] })
      onArchived?.(archived)
      client.setQueriesData<SkillsPage>({ queryKey: SKILLS_KEY }, (page) =>
        isSkillsPage(page) ? { ...page, items: page.items.filter((s) => s.id !== archived.id), total: Math.max(0, page.total - 1) } : page
      )
      return reloadSkillViews(client)
    }
  })
}
