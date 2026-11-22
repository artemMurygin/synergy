import { useState } from 'react'
import type { To } from 'react-router'
import { Alert } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import type { ApiError } from '@/lib/errors'
import type { Skill, SkillAgentGroup, SkillStatus } from '@/lib/schemas'
import { SKILL_BADGE_CLASS, SKILL_STATUS_LABEL } from '@/lib/status-labels'
import { cn } from '@/lib/utils'
import { countSkillStatuses } from '../model/skill-groups'
import { skillErrorMessage } from '../model/use-change-skill-status'
import { SkillCard } from './SkillCard'
import { layoutFor, SkillRow, useContainerWidth, type Notice } from './SkillsTable'

const ORDER: SkillStatus[] = ['planned', 'in_dev', 'testing', 'rework', 'launched']

/** «1 навык», «2 навыка», «5 навыков». */
export function skillsLabel(count: number): string {
  const tail = count % 100
  const last = count % 10
  const word = tail >= 11 && tail <= 14 ? 'навыков' : last === 1 ? 'навык' : last >= 2 && last <= 4 ? 'навыка' : 'навыков'
  return `${String(count)} ${word}`
}

export interface SkillsByAgentTableProps {
  /** Groups after the filters. */
  groups: SkillAgentGroup[]
  /** All groups: the header counts ignore the filter. */
  allGroups?: SkillAgentGroup[]
  skillHref: (id: string) => To
  linkState?: unknown
}

function Chevron({ open }: { open: boolean }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="size-[18px] shrink-0 text-ink-60" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d={open ? 'm6 9 6 6 6-6' : 'm9 18 6-6-6-6'} />
    </svg>
  )
}

function GroupHeader({ group, all, open, narrow, onToggle, regionId }: { group: SkillAgentGroup; all: Skill[]; open: boolean; narrow: boolean; onToggle: () => void; regionId: string }) {
  const counts = countSkillStatuses(all)
  const productNames = group.products.map((p) => p.name).join(', ')
  const nonZero = ORDER.filter((s) => counts[s] > 0)
  const total = <span className="shrink-0 text-[13px] leading-[15px] text-ink-60">{`· ${skillsLabel(all.length)}`}</span>
  return (
    <button
      type="button"
      aria-expanded={open}
      aria-controls={regionId}
      onClick={onToggle}
      className={cn(
        'w-full bg-surface-alt text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
        narrow ? 'flex flex-col gap-1 px-4 py-3' : 'flex h-14 items-center gap-3 px-5'
      )}
    >
      {narrow ? (
        <>
          <span className="flex items-center gap-2">
            <Chevron open={open} />
            <span className="min-w-0 flex-1 truncate text-[15px] font-semibold leading-[18px] text-ink">{group.agent.name}</span>
            <span className="shrink-0 text-[13px] leading-[15px] text-ink-60">{skillsLabel(all.length)}</span>
          </span>
          <span className="flex flex-col gap-0.5 pl-[26px]">
            <span className="text-xs leading-[14px] text-ink-60">{productNames}</span>
            <span className="text-xs leading-[14px] text-ink-80">{nonZero.map((s) => `${SKILL_STATUS_LABEL[s]} ${String(counts[s])}`).join(' · ')}</span>
          </span>
        </>
      ) : (
        <>
          <Chevron open={open} />
          <span title={group.agent.name} className="truncate text-[15px] font-semibold leading-[18px] text-ink">{group.agent.name}</span>
          <span title={productNames} className="min-w-0 truncate text-[13px] leading-[15px] text-ink-60">{productNames}</span>
          {total}
          <span className="ml-auto flex shrink-0 items-center gap-1.5">
            {nonZero.map((s) => (
              <Badge key={s} tone="neutral" className={SKILL_BADGE_CLASS[s]}>{`${SKILL_STATUS_LABEL[s]} · ${String(counts[s])}`}</Badge>
            ))}
          </span>
        </>
      )}
    </button>
  )
}

/** The "По агентам" skills list: a collapsible group per agent; rows are SkillsTable rows without the agent column. */
export function SkillsByAgentTable({ groups, allGroups, skillHref, linkState }: SkillsByAgentTableProps) {
  const { ref, width } = useContainerWidth()
  const layout = layoutFor(width, true)
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set())
  const [notice, setNotice] = useState<Notice | null>(null)
  const toggle = (id: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev)
      if (!next.delete(id)) next.add(id)
      return next
    })
  const onError = (skill: Skill, error: ApiError) => {
    const conflict = error.kind === 'conflict'
    setNotice({
      skillId: skill.id,
      conflict,
      title: conflict ? 'Статус уже изменили' : 'Не удалось изменить статус',
      text: conflict ? `${skillErrorMessage(error)} Проверьте и повторите действие.` : skillErrorMessage(error)
    })
  }
  const allSkillsOf = (g: SkillAgentGroup) => allGroups?.find((a) => a.agent.id === g.agent.id)?.skills ?? g.skills

  return (
    <div ref={ref} className="@container flex flex-col gap-4">
      {notice ? (
        <Alert title={notice.title}>
          <p>{notice.text}</p>
          <button type="button" className="mt-1 block text-[13px] font-semibold leading-[15px] text-brand-red focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={() => setNotice(null)}>
            Понятно
          </button>
        </Alert>
      ) : null}
      <div className="bg-surface">
        {!layout.cards ? (
          <Table className="table-fixed">
            <colgroup>
              <col />
              <col className="w-[140px]" />
              <col className="w-[64px]" />
              {layout.dateColumn ? <col className="w-[96px]" /> : null}
              <col className="w-[216px]" />
            </colgroup>
            <TableHeader className="border-t border-border">
              <TableRow className="hover:bg-transparent">
                <TableHead className="h-[34px] py-0 pr-4 leading-[13px]">Навык</TableHead>
                <TableHead className="h-[34px] px-0 py-0 pr-4">Статус</TableHead>
                <TableHead className="h-[34px] px-0 py-0 pr-4">Заявок</TableHead>
                {layout.dateColumn ? <TableHead className="h-[34px] px-0 py-0 pr-4">Изменён</TableHead> : null}
                <TableHead className="h-[34px] px-0 py-0 pr-5">
                  <span className="sr-only">Действие</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            {groups.map((g) => {
              const open = !collapsed.has(g.agent.id)
              const regionId = `skills-group-${g.agent.id}`
              const span = layout.dateColumn ? 5 : 4
              const products = g.products.map((p) => p.name).join(', ') || '—'
              return (
                <TableBody key={g.agent.id} id={regionId}>
                  <TableRow className="hover:bg-surface-alt">
                    <TableCell colSpan={span} className="p-0">
                      <GroupHeader group={g} all={allSkillsOf(g)} open={open} narrow={false} onToggle={() => toggle(g.agent.id)} regionId={regionId} />
                    </TableCell>
                  </TableRow>
                  {open
                    ? g.skills.map((skill) => (
                        <SkillRow key={skill.id} skill={skill} products={products} highlighted={notice?.conflict === true && notice.skillId === skill.id} layout={layout} skillHref={skillHref} linkState={linkState} onError={onError} />
                      ))
                    : null}
                </TableBody>
              )
            })}
          </Table>
        ) : (
          groups.map((g) => {
            const open = !collapsed.has(g.agent.id)
            const regionId = `skills-group-${g.agent.id}`
            return (
              <section key={g.agent.id} id={regionId} className="border-t border-border first:border-t-0">
                <GroupHeader group={g} all={allSkillsOf(g)} open={open} narrow onToggle={() => toggle(g.agent.id)} regionId={regionId} />
                {open
                  ? g.skills.map((skill) => (
                      <SkillCard key={skill.id} skill={skill} skillHref={skillHref} linkState={linkState} hideAgent products={g.products.map((p) => p.name).join(', ') || '—'} onError={onError} />
                    ))
                  : null}
              </section>
            )
          })
        )}
      </div>
    </div>
  )
}
