import type { AgentStatusCode, Catalog, CatalogAgent, CatalogSkill, ProductRef, SkillStatus } from '@/lib/schemas'

/** Roadmap columns, left to right. */
export const ROADMAP_ORDER: readonly SkillStatus[] = ['planned', 'in_dev', 'testing', 'rework', 'launched']

export interface RoadmapSkill extends CatalogSkill {
  agent: { id: string; name: string }
  products: ProductRef[]
}

export interface RoadmapGroup {
  status: SkillStatus
  skills: RoadmapSkill[]
}

/** An agent by id; an agent of several products appears in each branch with the same data, the first one is returned. */
export function selectAgent(catalog: Catalog, id: string): CatalogAgent | undefined {
  for (const product of catalog.products) {
    const found = product.agents.find((a) => a.id === id)
    if (found) return found
  }
  return undefined
}

/** Skills grouped by status in roadmap order. A skill is listed once; with productId only skills of its agents are kept. */
export function groupByStatus(catalog: Catalog, productId?: string): RoadmapGroup[] {
  const groups = new Map<SkillStatus, RoadmapSkill[]>(ROADMAP_ORDER.map((s) => [s, []]))
  const seen = new Set<string>()
  for (const product of catalog.products) {
    for (const agent of product.agents) {
      if (productId && !agent.products.some((p) => p.id === productId)) continue
      for (const skill of agent.skills) {
        if (seen.has(skill.id)) continue
        seen.add(skill.id)
        groups.get(skill.status)?.push({ ...skill, agent: { id: agent.id, name: agent.name }, products: agent.products })
      }
    }
  }
  return ROADMAP_ORDER.map((status) => ({ status, skills: groups.get(status) ?? [] }))
}

export interface AgentRoadmapGroup {
  agent: { id: string; name: string }
  products: ProductRef[]
  status: AgentStatusCode
  skillsByStatus: Record<SkillStatus, RoadmapSkill[]>
  launched: number
  total: number
}

/** One group per agent (an agent of several products is listed once), sorted by name; with productId only agents of that product. Agents without skills stay. */
export function groupByAgent(catalog: Catalog, productId?: string): AgentRoadmapGroup[] {
  const seen = new Set<string>()
  const groups: AgentRoadmapGroup[] = []
  for (const product of catalog.products) {
    for (const agent of product.agents) {
      if (seen.has(agent.id)) continue
      if (productId && !agent.products.some((p) => p.id === productId)) continue
      seen.add(agent.id)
      const skillsByStatus = Object.fromEntries(ROADMAP_ORDER.map((s) => [s, [] as RoadmapSkill[]])) as Record<SkillStatus, RoadmapSkill[]>
      for (const skill of agent.skills) {
        skillsByStatus[skill.status].push({ ...skill, agent: { id: agent.id, name: agent.name }, products: agent.products })
      }
      groups.push({
        agent: { id: agent.id, name: agent.name },
        products: agent.products,
        status: agent.status.code,
        skillsByStatus,
        launched: skillsByStatus.launched.length,
        total: agent.skills.length
      })
    }
  }
  return groups.sort((a, b) => a.agent.name.localeCompare(b.agent.name, 'ru'))
}
