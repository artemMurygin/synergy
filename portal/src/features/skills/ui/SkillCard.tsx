import { Link, type To } from 'react-router'
import type { ApiError } from '@/lib/errors'
import { formatDate } from '@/lib/format'
import type { Skill } from '@/lib/schemas'
import { SkillRowActions } from './SkillRowActions'
import { SkillStatusBadge, useSkillStatus } from './SkillStatusAction'

export interface SkillCardProps {
  skill: Skill
  skillHref: (id: string) => To
  linkState?: unknown
  /** In the "По агентам" view the agent is the group header, so the meta shows only the products. */
  hideAgent?: boolean
  /** Product names when the parent knows more than the skill itself (agent products from the catalog). */
  products?: string
  onError?: (skill: Skill, error: ApiError) => void
}

/** «1 заявка», «2 заявки», «5 заявок». */
export function requestsLabel(count: number): string {
  const tail = count % 100
  const last = count % 10
  const word = tail >= 11 && tail <= 14 ? 'заявок' : last === 1 ? 'заявка' : last >= 2 && last <= 4 ? 'заявки' : 'заявок'
  return `${String(count)} ${word}`
}

function FileIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="size-3.5 text-ink-40" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z" />
      <path d="M14 2v4a2 2 0 0 0 2 2h4" />
      <path d="M10 9H8" />
      <path d="M16 13H8" />
      <path d="M16 17H8" />
    </svg>
  )
}

/** A table row as a card, for a narrow container (Skill Card / Master). */
export function SkillCard({ skill, skillHref, linkState, hideAgent = false, products, onError }: SkillCardProps) {
  const state = useSkillStatus(skill)
  const productNames = products ?? (skill.products.map((p) => p.name).join(', ') || '—')
  return (
    <article className="flex flex-col gap-2.5 border-t border-border bg-surface p-4 first:border-t-0">
      <div className="flex items-start justify-between gap-2.5">
        <Link
          to={skillHref(skill.id)}
          state={linkState}
          className="min-w-0 break-words text-[15px] font-semibold leading-5 text-ink hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {skill.name}
        </Link>
        <span className="shrink-0">
          <SkillStatusBadge status={state.status} />
        </span>
      </div>
      <p className="text-xs leading-[14px] text-ink-60">{hideAgent ? productNames : `${skill.agent.name} · ${productNames}`}</p>
      <div className="flex items-center gap-1.5">
        <FileIcon />
        <span className="text-[13px] font-semibold leading-[15px] text-ink-80">{requestsLabel(skill.requestsCount)}</span>
        <span className="text-[13px] leading-[15px] text-ink-60">{`· с ${formatDate(skill.statusChangedAt)}`}</span>
      </div>
      <SkillRowActions skill={skill} size="card" state={state} onError={onError ? (error) => onError(skill, error) : undefined} />
    </article>
  )
}
