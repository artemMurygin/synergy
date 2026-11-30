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

/** the page title, or null when it is missing or blank */
export function pageTitle(title: string | null): string | null {
  return title === null || title.trim() === '' ? null : title
}

/** the path of a page address: `/about/blog/post` */
export function pagePath(url: string): string {
  try {
    const { pathname, search } = new URL(url)
    return pathname + search
  } catch {
    return url
  }
}
