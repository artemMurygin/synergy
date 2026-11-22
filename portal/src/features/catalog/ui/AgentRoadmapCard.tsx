import { useId, useState } from 'react'
import { Link, type To } from 'react-router'
import { Badge } from '@/components/ui/badge'
import { SKILL_BADGE_CLASS, SKILL_STATUS_LABEL } from '@/lib/status-labels'
import { ROADMAP_ORDER, type AgentRoadmapGroup } from '../model/roadmap'
import { AgentProgress } from './AgentProgress'
import { AgentStatusBadge } from './AgentStatusBadge'

const SVG = { 'aria-hidden': true, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' } as const

/** Agent as a card for narrow containers: progress, summary by status, expandable list of skills (links). */
export function AgentRoadmapCard({ group, skillHref, linkState }: { group: AgentRoadmapGroup; skillHref: (id: string) => To; linkState?: unknown }) {
  const [open, setOpen] = useState(false)
  const listId = useId()
  const filled = ROADMAP_ORDER.filter((s) => group.skillsByStatus[s].length > 0)
  const summary = filled.map((s) => `${SKILL_STATUS_LABEL[s]} ${group.skillsByStatus[s].length}`).join(' · ')

  return (
    <article className="flex min-w-0 flex-col rounded-lg border border-border bg-surface">
      <div className="flex flex-col gap-2.5 p-4">
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 flex-col gap-0.5">
            <h3 className="text-base font-bold text-ink">
              <Link to={`/catalog/agents/${encodeURIComponent(group.agent.id)}`} className="hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
                {group.agent.name}
              </Link>
            </h3>
            <p className="text-xs text-ink-60">{group.products.map((p) => p.name).join(', ')}</p>
          </div>
          <AgentStatusBadge status={group.status} />
        </div>
        {group.total === 0 ? <p className="text-xs text-ink-60">Навыков пока нет</p> : null}
        <AgentProgress launched={group.launched} total={group.total} />
        {group.total > 0 ? <p className="text-xs text-ink-60">{summary}</p> : null}
      </div>
      {group.total > 0 ? (
        <>
          <button
            type="button"
            aria-expanded={open}
            aria-controls={listId}
            onClick={() => setOpen((v) => !v)}
            className="flex h-11 items-center justify-between gap-2 border-t border-border px-4 text-sm font-semibold text-ink focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
          >
            <span>{open ? 'Скрыть навыки' : `Показать навыки · ${group.total}`}</span>
            <svg {...SVG} className={`size-[18px] text-ink-60 transition-transform ${open ? 'rotate-180' : ''}`}>
              <path d="m6 9 6 6 6-6" />
            </svg>
          </button>
          <div id={listId} hidden={!open} className="flex flex-col pb-2">
            {open
              ? filled.map((status) => (
                  <div key={status} className="flex flex-col pt-2">
                    <div className="px-4 pb-1">
                      <Badge tone="neutral" className={SKILL_BADGE_CLASS[status]}>{`${SKILL_STATUS_LABEL[status]} · ${group.skillsByStatus[status].length}`}</Badge>
                    </div>
                    {group.skillsByStatus[status].map((skill) => (
                      <Link
                        key={skill.id}
                        to={skillHref(skill.id)}
                        state={linkState}
                        className="flex min-h-11 items-center justify-between gap-2 px-4 text-sm font-medium text-ink hover:bg-surface-alt focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
                      >
                        <span className="min-w-0 truncate">{skill.name}</span>
                        <svg {...SVG} className="size-4 shrink-0 text-ink-40">
                          <path d="m9 18 6-6-6-6" />
                        </svg>
                      </Link>
                    ))}
                  </div>
                ))
              : null}
          </div>
        </>
      ) : null}
    </article>
  )
}
