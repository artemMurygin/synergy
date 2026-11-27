import type { TreeSelectNode } from '@/components/ui/tree-select'

export interface SectionCount {
  section: string
  count: number
}

interface MutableNode {
  value: string
  label: string
  own: number
  children: Map<string, MutableNode>
}

function toNode(node: MutableNode): TreeSelectNode {
  const children = [...node.children.values()].sort((a, b) => (a.value < b.value ? -1 : a.value > b.value ? 1 : 0)).map(toNode)
  const count = node.own + children.reduce((sum, child) => sum + child.count, 0)
  return children.length > 0 ? { value: node.value, label: node.label, count, children } : { value: node.value, label: node.label, count }
}

function filterNodes(nodes: readonly TreeSelectNode[], needle: string): TreeSelectNode[] {
  const result: TreeSelectNode[] = []
  for (const node of nodes) {
    const children = node.children ? filterNodes(node.children, needle) : []
    if (node.value.toLowerCase().includes(needle) || children.length > 0) {
      result.push(children.length > 0 ? { ...node, children } : { value: node.value, label: node.label, count: node.count })
    }
  }
  return result
}

/**
 * Builds the section tree by path segments. A node's count is the sum of its subtree; siblings are sorted by path.
 * The root section `/` is a node of its own. The search keeps nodes whose path contains the substring and their ancestors.
 */
export function buildSiteTree(sections: readonly SectionCount[], search = ''): TreeSelectNode[] {
  const top = new Map<string, MutableNode>()
  for (const { section, count } of sections) {
    const segments = section.split('/').filter(Boolean)
    if (segments.length === 0) {
      const root = top.get('/') ?? { value: '/', label: '/', own: 0, children: new Map() }
      root.own += count
      top.set('/', root)
      continue
    }
    let level = top
    let path = ''
    segments.forEach((segment, index) => {
      path += `/${segment}`
      let node = level.get(segment)
      if (!node) {
        node = { value: path, label: segment, own: 0, children: new Map() }
        level.set(segment, node)
      }
      if (index === segments.length - 1) node.own += count
      level = node.children
    })
  }
  const tree = [...top.values()].sort((a, b) => (a.value < b.value ? -1 : a.value > b.value ? 1 : 0)).map(toNode)
  const needle = search.trim().toLowerCase()
  return needle ? filterNodes(tree, needle) : tree
}
