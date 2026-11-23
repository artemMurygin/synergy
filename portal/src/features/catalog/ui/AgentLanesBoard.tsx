import { Link, type To } from 'react-router'
import { Badge } from '@/components/ui/badge'
import { SKILL_BADGE_CLASS, SKILL_STATUS_LABEL } from '@/lib/status-labels'
import { ROADMAP_ORDER, type AgentRoadmapGroup } from '../model/roadmap'
import { AgentProgress } from './AgentProgress'
import { AgentRoadmapCard } from './AgentRoadmapCard'
import { AgentStatusBadge } from './AgentStatusBadge'

const GRID = 'grid grid-cols-[220px_repeat(5,minmax(0,1fr))] gap-3 px-4'

function AgentLaneHeader({ group }: { group: AgentRoadmapGroup }) {
  return (
    <div className="flex min-w-0 flex-col items-start gap-2 py-4">
      <h3 className="max-w-full text-[15px] font-bold leading-tight text-ink">
        <Link
          to={`/catalog/agents/${encodeURIComponent(group.agent.id)}`}
          title={group.agent.name}
          className="block truncate hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          {group.agent.name}
        </Link>
      </h3>
      <p className="max-w-full truncate text-xs text-ink-60" title={group.products.map((p) => p.name).join(', ')}>
        {group.products.map((p) => p.name).join(', ')}
      </p>
      <AgentStatusBadge status={group.status} />
      {group.total === 0 ? <p className="text-xs text-ink-60">Навыков пока нет</p> : null}
      <AgentProgress launched={group.launched} total={group.total} className="w-full pt-1" />
    </div>
  )
}

/** Agents as lanes (agent + five status cells) at container width ≥ 880 px, as `AgentRoadmapCard` list below. */
export function AgentLanesBoard({ groups, skillHref, linkState }: { groups: AgentRoadmapGroup[]; skillHref: (id: string) => To; linkState?: unknown }) {
  const totals = Object.fromEntries(ROADMAP_ORDER.map((s) => [s, groups.reduce((n, g) => n + g.skillsByStatus[s].length, 0)]))
  return (
    <div className="@container">
      <div data-testid="agent-lanes" className="hidden flex-col gap-3 @min-[880px]:flex">
        <div data-testid="lane-head" className={`${GRID} sticky top-0 z-10 h-11 items-center rounded-md bg-surface-alt`}>
          <span className="text-[11px] font-bold tracking-wider text-ink-60">АГЕНТ</span>
          {ROADMAP_ORDER.map((status) => (
            <div key={status} className="flex min-w-0 items-center gap-2">
              <Badge tone="neutral" className={SKILL_BADGE_CLASS[status]}>
                {SKILL_STATUS_LABEL[status]}
              </Badge>
              <span className="text-[13px] font-bold text-ink-60">{totals[status]}</span>
            </div>
          ))}
        </div>
        {groups.map((group) => (
          <section key={group.agent.id} aria-label={group.agent.name} className={`${GRID} items-start rounded-lg border border-border bg-surface`}>
            <AgentLaneHeader group={group} />
            {ROADMAP_ORDER.map((status) => (
              <div key={status} data-status={status} className="flex min-w-0 flex-col gap-2 py-3">
                {group.skillsByStatus[status].map((skill) => (
                  <Link
                    key={skill.id}
                    to={skillHref(skill.id)}
                    state={linkState}
                    title={skill.name}
                    className="rounded-md border border-border bg-surface px-3 py-2.5 text-sm font-semibold leading-[1.3] text-ink transition-colors hover:border-border-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  >
                    <span className="line-clamp-2">{skill.name}</span>
                  </Link>
                ))}
              </div>
            ))}
          </section>
        ))}
      </div>
      <ul data-testid="agent-cards" className="grid grid-cols-1 gap-3 @min-[880px]:hidden @min-[640px]:grid-cols-[repeat(auto-fill,minmax(300px,1fr))]">
        {groups.map((group) => (
          <li key={group.agent.id} className="min-w-0">
            <AgentRoadmapCard group={group} skillHref={skillHref} linkState={linkState} />
          </li>
        ))}
      </ul>
    </div>
  )
}
