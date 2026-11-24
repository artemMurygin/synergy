import { BadgeCheck } from '../../icons'

export type FlagChipProps = { label: string }

/** Boolean attribute as a chip: the column label with a check, no "да". */
export function FlagChip({ label }: FlagChipProps) {
  return (
    <span className="inline-flex h-[22px] items-center gap-1 rounded-pill bg-success-soft pr-2 pl-1.5">
      <BadgeCheck size={14} className="text-success" />
      <span className="text-xs leading-none font-medium whitespace-nowrap text-ink-80">{label}</span>
    </span>
  )
}
