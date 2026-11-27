export interface PageGroup<T extends { section: string }> {
  section: string
  /** the first `limit` pages of the group */
  items: T[]
  total: number
  /** pages behind the "show N more pages" button */
  hiddenCount: number
}

/** Groups pages by section in the order the sections first appear in the response. */
export function groupPagesBySection<T extends { section: string }>(items: readonly T[], limit: number): PageGroup<T>[] {
  const bySection = new Map<string, T[]>()
  for (const item of items) {
    const list = bySection.get(item.section)
    if (list) list.push(item)
    else bySection.set(item.section, [item])
  }
  return [...bySection].map(([section, list]) => ({
    section,
    items: list.slice(0, limit),
    total: list.length,
    hiddenCount: Math.max(0, list.length - limit)
  }))
}
