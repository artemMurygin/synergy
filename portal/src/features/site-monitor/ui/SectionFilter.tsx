import { useMemo } from 'react'
import { TreeSelect } from '@/components/ui/tree-select'
import { buildSiteTree, type SectionCount } from '../model/site-tree'

interface SectionFilterProps {
  sections: readonly SectionCount[]
  value: string | null
  onChange: (section: string | null) => void
  /** inside a bottom sheet: the popover is in the flow, so the sheet body is not clipping it */
  inline?: boolean
}

/** The section tree popover (frame CxM0D): the picked section includes its subsections. */
export function SectionFilter({ sections, value, onChange, inline }: SectionFilterProps) {
  const nodes = useMemo(() => buildSiteTree(sections), [sections])
  return (
    <TreeSelect
      nodes={nodes}
      inline={inline}
      value={value}
      onChange={onChange}
      ariaLabel="Раздел"
      searchPlaceholder="Раздел или часть адреса"
      allLabel="Все разделы"
      resetLabel="Сбросить раздел"
      emptyLabel="Ничего не найдено"
    />
  )
}
