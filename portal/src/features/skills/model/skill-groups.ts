import { skillStatusSchema, type Skill, type SkillAgentGroup, type SkillStatus } from '@/lib/schemas'

export interface SkillGroupFilter {
  status?: SkillStatus
  productId?: string
  search?: string
}

/** Filters skills of every group; groups left without skills disappear, the order is kept. */
export function filterSkillGroups(groups: readonly SkillAgentGroup[], filter: SkillGroupFilter): SkillAgentGroup[] {
  const needle = filter.search?.trim().toLowerCase() ?? ''
  const matches = (s: Skill, agentName: string): boolean =>
    (!filter.status || s.status === filter.status) &&
    (!filter.productId || s.products.some((p) => p.id === filter.productId)) &&
    (!needle || s.name.toLowerCase().includes(needle) || s.description.toLowerCase().includes(needle) || agentName.toLowerCase().includes(needle))
  return groups.flatMap((g) => {
    const skills = g.skills.filter((s) => matches(s, g.agent.name))
    return skills.length > 0 ? [{ ...g, skills }] : []
  })
}

export type SkillStatusCounts = Record<SkillStatus, number> & { all: number }

export function countSkillStatuses(skills: readonly Pick<Skill, 'status'>[]): SkillStatusCounts {
  const counts = { all: skills.length } as SkillStatusCounts
  for (const status of skillStatusSchema.options) counts[status] = 0
  for (const s of skills) counts[s.status] += 1
  return counts
}
