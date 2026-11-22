import { useState } from 'react'
import { ActionMenu, type ActionMenuItem } from '@/components/ui/action-menu'
import { Button } from '@/components/ui/button'
import type { ApiError } from '@/lib/errors'
import type { Skill, SkillStatus } from '@/lib/schemas'
import { cn } from '@/lib/utils'
import { ArchiveSkillAction } from './ArchiveSkillAction'
import { ACTION_LABEL, ArrowRight, Undo, useSkillStatus, type SkillStatusState } from './SkillStatusAction'

export interface SkillRowActionsProps {
  skill: Skill
  /** `row`: 36 px buttons in a table row; `card`: 40 px, the main button takes the free width. */
  size?: 'row' | 'card'
  /** The status state of the row when the parent already uses it (the badge shows the same answer). */
  state?: SkillStatusState
  onError?: (error: ApiError) => void
}

/** The main button is the forward step ("rework" goes to the menu unless it is the only one). */
function pickMain(next: SkillStatus[]): SkillStatus | undefined {
  return next.find((s) => s !== 'rework') ?? next[0]
}

/** The main next-status button and the "more" menu: the other status and "Архивировать" (confirmed in a dialog). */
export function SkillRowActions({ skill, size = 'row', state, onError }: SkillRowActionsProps) {
  const own = useSkillStatus(skill)
  const { change, next } = state ?? own
  const [archiveOpen, setArchiveOpen] = useState(false)
  const card = size === 'card'
  const main = pickMain(next)
  const go = (to: SkillStatus) => change.mutate({ skillId: skill.id, to }, { onError })

  const items: ActionMenuItem[] = [
    ...next.filter((to) => to !== main).map((to): ActionMenuItem => ({ label: ACTION_LABEL[to], disabled: change.isPending, onSelect: () => go(to) })),
    ...(next.some((to) => to !== main) ? (['separator'] as const) : []),
    { label: 'Архивировать', tone: 'danger', onSelect: () => setArchiveOpen(true) }
  ]

  return (
    <div className={cn('flex items-center gap-2', card && 'w-full pt-1')}>
      {main ? (
        <Button
          size="sm"
          variant={main === 'launched' ? 'default' : 'outline'}
          className={cn('px-3.5', card ? 'h-10 flex-1' : 'h-9')}
          disabled={change.isPending}
          onClick={() => go(main)}
        >
          {ACTION_LABEL[main]}
          {main === 'rework' ? <Undo /> : <ArrowRight />}
        </Button>
      ) : null}
      <ActionMenu label={`Ещё действия с навыком «${skill.name}»`} items={items} className={cn('shrink-0', card && 'size-10')} />
      <ArchiveSkillAction skillId={skill.id} skillName={skill.name} open={archiveOpen} onOpenChange={setArchiveOpen} />
    </div>
  )
}
