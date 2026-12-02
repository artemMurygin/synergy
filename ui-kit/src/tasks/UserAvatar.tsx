import { cn } from '../lib/cn'

export function initialsOf(name: string | null): string {
  const [first = '', second = ''] = (name ?? '').trim().split(/\s+/)
  if (first === '') return '—'
  return (second === '' ? first.slice(0, 2) : first.slice(0, 1) + second.slice(0, 1)).toUpperCase()
}

/** Декоративный: имя всегда рядом текстом. */
export function UserAvatar({ name, size = 'md', className }: { name: string | null; size?: 'sm' | 'md'; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-full bg-surface-sunken leading-none font-semibold text-ink-80 select-none',
        size === 'sm' ? 'size-6 text-[10px]' : 'size-[26px] text-[11px]',
        className,
      )}
    >
      {initialsOf(name)}
    </span>
  )
}
