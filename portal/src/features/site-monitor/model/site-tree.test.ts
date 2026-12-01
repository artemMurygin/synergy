import { describe, expect, it } from 'vitest'
import { groupPagesBySection } from './page-groups'
import { buildSiteTree } from './site-tree'

const sections = [
  { section: '/programs/bachelor', count: 3 },
  { section: '/', count: 1 },
  { section: '/about/price', count: 2 },
  { section: '/about', count: 4 },
  { section: '/programs/master/it', count: 5 }
]

describe('buildSiteTree', () => {
  it('builds nodes by path segments, sorted by path, with subtree sums', () => {
    const tree = buildSiteTree(sections)
    expect(tree.map((n) => n.value)).toEqual(['/', '/about', '/programs'])
    const about = tree[1]!
    expect(about).toMatchObject({ label: 'about', count: 6 })
    expect(about.children?.map((n) => [n.value, n.count])).toEqual([['/about/price', 2]])
    const programs = tree[2]!
    expect(programs.count).toBe(8)
    expect(programs.children?.map((n) => n.value)).toEqual(['/programs/bachelor', '/programs/master'])
    expect(programs.children?.[1]?.children?.[0]).toMatchObject({ value: '/programs/master/it', label: 'it', count: 5 })
  })

  it('root section is its own node and does not absorb the others', () => {
    expect(buildSiteTree(sections)[0]).toMatchObject({ value: '/', count: 1 })
  })

  it('empty input gives an empty tree', () => {
    expect(buildSiteTree([])).toEqual([])
  })

  it('search keeps matching nodes and their ancestors only', () => {
    const tree = buildSiteTree(sections, 'MASTER')
    expect(tree.map((n) => n.value)).toEqual(['/programs'])
    expect(tree[0]?.children?.map((n) => n.value)).toEqual(['/programs/master'])
    expect(tree[0]?.children?.[0]?.children?.map((n) => n.value)).toEqual(['/programs/master/it'])
    // counts stay those of the whole tree
    expect(tree[0]?.count).toBe(8)
  })

  it('search without matches gives an empty tree, blank search is no filter', () => {
    expect(buildSiteTree(sections, 'zzz')).toEqual([])
    expect(buildSiteTree(sections, '  ')).toHaveLength(3)
  })
})

describe('groupPagesBySection', () => {
  const items = [
    { url: 'a1', section: '/a' },
    { url: 'b1', section: '/b' },
    { url: 'a2', section: '/a' },
    { url: 'a3', section: '/a' },
    { url: 'b2', section: '/b' }
  ]

  it('keeps group order of the response and limits items with hiddenCount', () => {
    const groups = groupPagesBySection(items, 2)
    expect(groups.map((g) => g.section)).toEqual(['/a', '/b'])
    expect(groups[0]).toMatchObject({ total: 3, hiddenCount: 1 })
    expect(groups[0]?.items.map((i) => i.url)).toEqual(['a1', 'a2'])
    expect(groups[1]).toMatchObject({ total: 2, hiddenCount: 0 })
  })

  it('empty list gives no groups, large limit hides nothing', () => {
    expect(groupPagesBySection([], 5)).toEqual([])
    expect(groupPagesBySection(items, 100).every((g) => g.hiddenCount === 0)).toBe(true)
  })
})
