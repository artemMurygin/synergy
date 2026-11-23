import { describe, expect, it } from 'vitest'
import { skillFixture } from '@/test/helpers'
import type { Skill, SkillAgentGroup } from '@/lib/schemas'
import { countSkillStatuses, filterSkillGroups } from './skill-groups'

const sk = (id: string, over: Partial<Skill> = {}): Skill => ({ ...skillFixture, id, name: id, description: '', products: [], ...over })
const p1 = { id: 'p1', slug: 'p1', name: 'P1' }
const p2 = { id: 'p2', slug: 'p2', name: 'P2' }
const groups: SkillAgentGroup[] = [
  { agent: { id: 'a1', name: 'A1' }, products: [p1], skills: [sk('s1', { status: 'planned', products: [p1] }), sk('s2', { status: 'launched', products: [p1, p2], description: 'Делает ОТЧЁТ' })] },
  { agent: { id: 'a2', name: 'A2' }, products: [p2], skills: [sk('s3', { status: 'planned', products: [p2], name: 'Сводка' })] },
  { agent: { id: 'a3', name: 'A3' }, products: [], skills: [sk('s4', { status: 'testing' })] }
]
const ids = (g: SkillAgentGroup[]) => g.map((x) => x.skills.map((s) => s.id))

describe('filterSkillGroups', () => {
  it('without filters returns everything in order', () => {
    expect(ids(filterSkillGroups(groups, {}))).toEqual([['s1', 's2'], ['s3'], ['s4']])
  })
  it('filters by status and drops empty groups', () => {
    expect(ids(filterSkillGroups(groups, { status: 'planned' }))).toEqual([['s1'], ['s3']])
  })
  it('filters by product', () => {
    expect(ids(filterSkillGroups(groups, { productId: 'p2' }))).toEqual([['s2'], ['s3']])
  })
  it('searches name and description case-insensitively', () => {
    expect(ids(filterSkillGroups(groups, { search: 'отчёт' }))).toEqual([['s2']])
    expect(ids(filterSkillGroups(groups, { search: 'a2' }))).toEqual([['s3']])
    expect(ids(filterSkillGroups(groups, { search: 'СВОДКА' }))).toEqual([['s3']])
  })
  it('combines filters and does not mutate the input', () => {
    expect(ids(filterSkillGroups(groups, { status: 'launched', productId: 'p1', search: 'отч' }))).toEqual([['s2']])
    expect(filterSkillGroups(groups, { status: 'rework' })).toEqual([])
    expect(groups[0]?.skills).toHaveLength(2)
  })
})

describe('countSkillStatuses', () => {
  it('counts every status and all', () => {
    const skills = [sk('1', { status: 'planned' }), sk('2', { status: 'planned' }), sk('3', { status: 'launched' })]
    expect(countSkillStatuses(skills)).toEqual({ all: 3, planned: 2, in_dev: 0, testing: 0, rework: 0, launched: 1 })
  })
  it('is zeroed for empty input', () => {
    expect(countSkillStatuses([]).all).toBe(0)
  })
})
