import { useEffect, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router'
import { ActionMenu } from '@/components/ui/action-menu'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Sheet } from '@/components/ui/sheet'
import { ApiError } from '@/lib/errors'
import { formatDate } from '@/lib/format'
import type { LinkedRequest, Skill, SkillDetail } from '@/lib/schemas'
import { cn } from '@/lib/utils'
import { skillDetailQuery } from '../model/skills.queries'
import { skillErrorMessage } from '../model/use-change-skill-status'
import { useSkillPanelParam } from '../model/use-skill-panel-param'
import { ArchiveSkillAction } from './ArchiveSkillAction'
import { ACTION_LABEL, ArrowRight, SkillStatusBadge, Undo, useSkillStatus } from './SkillStatusAction'

const icon = { 'aria-hidden': true, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' } as const

/* Stands in for the skill while the detail is not loaded: the hooks below must run on every render. */
const NO_SKILL: Skill = {
  id: '',
  name: '',
  description: '',
  status: 'planned',
  agent: { id: '', name: '' },
  requestsCount: 0,
  createdAt: '1970-01-01T00:00:00.000Z',
  statusChangedAt: '1970-01-01T00:00:00.000Z',
  products: [],
  nextStatuses: [],
  archivedAt: null
}

const isGone = (error: unknown) => error instanceof ApiError && (error.status === 404 || error.status === 400)

function Skeleton({ className }: { className: string }) {
  return <div className={cn('rounded-sm bg-surface-sunken', className)} />
}

function LoadingBody() {
  return (
    <div aria-busy="true" className="flex flex-col gap-3">
      <Skeleton className="h-3.5 w-full" />
      <Skeleton className="h-3.5 w-full" />
      <Skeleton className="h-3.5 w-[300px] max-w-full" />
      <div className="flex flex-col gap-3.5 pt-5">
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="flex gap-3">
            <Skeleton className="h-3.5 w-[100px]" />
            <Skeleton className="h-3.5 w-40" />
          </div>
        ))}
      </div>
    </div>
  )
}

function Notice({ tone, children, action, glyph }: { tone: 'neutral' | 'warning'; children: ReactNode; action: ReactNode; glyph: ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-4 pt-5">
      <div className={cn('flex size-12 items-center justify-center rounded-pill text-ink-60', tone === 'warning' ? 'bg-warning-soft text-warning' : 'bg-surface-sunken')}>{glyph}</div>
      <p className="text-[15px] leading-normal text-ink-80">{children}</p>
      {action}
    </div>
  )
}

function Prop({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex gap-3 border-b border-border/60 py-[11px] last:border-b-0">
      <dt className="w-[136px] shrink-0 text-[13px] text-ink-60">{label}</dt>
      <dd className="min-w-0 flex-1 text-sm break-words text-ink">{children}</dd>
    </div>
  )
}

function Requests({ requests }: { requests: LinkedRequest[] }) {
  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <h3 className="text-[15px] font-bold text-ink">Привязанные заявки</h3>
        <span className="text-[13px] font-bold text-ink-60">{requests.length}</span>
      </div>
      {requests.length === 0 ? (
        <div className="flex flex-col gap-1 rounded-md bg-surface-alt p-4">
          <p className="text-sm font-semibold text-ink">Заявок пока нет</p>
          <p className="text-[13px] leading-[1.4] text-ink-60">Заявка привязывается к навыку, когда разработчик принимает её в работу.</p>
        </div>
      ) : (
        <ul className="flex flex-col overflow-hidden rounded-md border border-border">
          {requests.map((request) => (
            <li key={request.id} className="border-b border-border last:border-b-0">
              <Link to={`/requests/${request.id}`} className="flex items-center gap-3 px-3.5 py-3 outline-none hover:bg-surface-alt focus-visible:bg-surface-alt focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset">
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="truncate text-sm font-semibold text-ink" title={request.title}>
                    {request.title}
                  </span>
                  <span className="text-xs text-ink-60">
                    {request.author.fullName} · {formatDate(request.createdAt)}
                  </span>
                </span>
                <svg {...icon} className="size-4 shrink-0 text-ink-40">
                  <path d="m9 18 6-6-6-6" />
                </svg>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function Details({ skill }: { skill: SkillDetail }) {
  return (
    <>
      {skill.description ? <p className="text-[15px] leading-normal whitespace-pre-line text-ink-80">{skill.description}</p> : <p className="text-[15px] text-ink-40">Описания пока нет</p>}
      <dl className="flex flex-col">
        <Prop label="Агент">
          <Link to={`/catalog/agents/${skill.agent.id}`} className="inline-flex items-center gap-1 font-semibold text-brand-red hover:underline">
            {skill.agent.name}
            <svg {...icon} className="size-4">
              <path d="M7 7h10v10" />
              <path d="M7 17 17 7" />
            </svg>
          </Link>
        </Prop>
        <Prop label="Продукты">{skill.products.map((p) => p.name).join(', ') || '—'}</Prop>
        <Prop label="Создан">{formatDate(skill.createdAt)}</Prop>
        <Prop label="Статус изменён">{formatDate(skill.statusChangedAt)}</Prop>
        <Prop label="Заявок">{skill.requestsCount}</Prop>
      </dl>
      {skill.requests !== null ? <Requests requests={skill.requests} /> : null}
    </>
  )
}

/** The skill card in a side panel; it reads `?skill=` from the address and loads the skill itself. */
export function SkillPanel() {
  const { skillId, close } = useSkillPanelParam()
  /* an archived skill is gone from the cache: the still-mounted observer must not request it again */
  const [archivedId, setArchivedId] = useState<string | null>(null)
  const query = useQuery({ ...skillDetailQuery(skillId ?? ''), enabled: skillId !== null && skillId !== archivedId })
  const skill = query.data
  const state = useSkillStatus(skill ?? NO_SKILL)
  const [archiveOpen, setArchiveOpen] = useState(false)
  const { reset } = state.change

  /* the panel stays mounted between openings: drop per-skill state when the opened skill changes or the panel closes */
  useEffect(() => {
    reset()
    setArchiveOpen(false)
    if (skillId === null) setArchivedId(null)
  }, [skillId, reset])

  if (skillId === null) return null

  const common = { open: true, onClose: close, eyebrow: 'НАВЫК' }

  if (!skill) {
    if (query.isError) {
      const gone = isGone(query.error)
      return (
        <Sheet
          {...common}
          title={gone ? 'Навык не найден' : 'Не удалось загрузить навык'}
          body={
            gone ? (
              <Notice
                tone="neutral"
                glyph={
                  <svg {...icon} className="size-[22px]">
                    <circle cx="11" cy="11" r="8" />
                    <path d="m21 21-4.3-4.3" />
                  </svg>
                }
                action={
                  <Button variant="outline" className="h-11 px-6 text-sm" onClick={close}>
                    Закрыть
                  </Button>
                }
              >
                Возможно, навык перенесли в архив или ссылка устарела. Список под панелью продолжает работать.
              </Notice>
            ) : (
              <Notice
                tone="warning"
                glyph={
                  <svg {...icon} className="size-[22px]">
                    <path d="m21.7 18-8-14a2 2 0 0 0-3.4 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.7-3Z" />
                    <path d="M12 9v4M12 17h.01" />
                  </svg>
                }
                action={
                  <Button className="h-11 px-6 text-sm" disabled={query.isFetching} onClick={() => void query.refetch()}>
                    Повторить
                  </Button>
                }
              >
                Сервер не ответил. Проверьте соединение и попробуйте ещё раз.
              </Notice>
            )
          }
        />
      )
    }
    return <Sheet {...common} title="Загрузка навыка" loading body={<LoadingBody />} />
  }

  const developer = skill.requests !== null
  const { change, next, status } = state
  const [main, ...rest] = [...next].sort((a, b) => Number(a === 'rework') - Number(b === 'rework'))
  const button = (to: (typeof next)[number], order: string) => (
    <Button
      key={to}
      size="sm"
      variant={to === 'launched' ? 'default' : 'outline'}
      className={cn('h-11 sm:h-10', order)}
      disabled={change.isPending}
      onClick={() => change.mutate({ skillId: skill.id, to })}
    >
      {ACTION_LABEL[to]}
      {to === 'rework' ? <Undo /> : <ArrowRight />}
    </Button>
  )
  /* Desktop row: "ещё" on the left, the "rework" step before the forward one; on mobile the forward step takes the full width */
  const secondary = rest[0]

  return (
    <Sheet
      {...common}
      title={skill.name}
      header={
        <>
          <SkillStatusBadge status={status} />
          <span className="text-xs text-ink-60">с {formatDate(skill.statusChangedAt)}</span>
        </>
      }
      body={<Details skill={skill} />}
      footer={
        developer ? (
          <div className="flex w-full flex-col gap-3">
            {change.isError ? <Alert>{skillErrorMessage(change.error)}</Alert> : null}
            <div className="grid grid-cols-[1fr_44px] gap-2 sm:flex sm:items-center">
              <div className="order-3 sm:order-none">
                <ActionMenu
                  label={`Ещё действия с навыком «${skill.name}»`}
                  placement="top-end"
                  align="start-sm"
                  className="size-11 sm:size-10 sm:rounded-lg"
                  items={[{ label: 'Архивировать', tone: 'danger', onSelect: () => setArchiveOpen(true) }]}
                />
              </div>
              <span className="hidden flex-1 sm:block" />
              {secondary ? button(secondary, 'order-2 sm:order-none') : null}
              {main ? button(main, 'order-1 col-span-2 sm:order-none sm:col-span-1') : null}
              <ArchiveSkillAction skillId={skill.id} skillName={skill.name} open={archiveOpen} onOpenChange={setArchiveOpen} onArchived={() => {
                setArchivedId(skill.id)
                close()
              }} />
            </div>
          </div>
        ) : undefined
      }
    />
  )
}
