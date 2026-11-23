import type { ReactNode } from 'react'
import { Badge } from '@/components/ui/badge'
import type { IdeaRequest } from '@/lib/schemas'

const WEEKS_PER_MONTH = 4.3
const DAYS_PER_MONTH = 30
const PERIOD_FULL = { day: 'день', week: 'нед', month: 'мес' } as const

/** Estimated hours saved per month, computed on the client from the questionnaire. */
function monthlySavings(request: IdeaRequest): string {
  const perMonth =
    request.frequency.period === 'day'
      ? request.frequency.count * DAYS_PER_MONTH
      : request.frequency.period === 'week'
        ? request.frequency.count * WEEKS_PER_MONTH
        : request.frequency.count
  const hours = (perMonth * request.minutesPerRun * request.peopleCount) / 60
  const value = hours < 10 ? (Math.floor(hours * 10) / 10).toString().replace('.', ',') : String(Math.floor(hours))
  return `≈ ${value} ч`
}

function Fact({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className="flex flex-col gap-0.5 rounded-lg bg-surface-alt p-3.5 min-[900px]:p-4">
      <dd className={`font-display text-[22px] font-medium leading-none tracking-[-0.4px] ${accent ? 'text-brand-red' : 'text-ink'}`}>
        {value}
      </dd>
      <dt className="text-xs font-medium text-ink-60">{label}</dt>
    </div>
  )
}

const TEXT = 'whitespace-pre-wrap break-words text-[15px] leading-[1.55] text-ink-80'

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <h2 className="text-[13px] font-bold leading-[15px] text-ink">{title}</h2>
      {children}
    </div>
  )
}

function TextBlock({ title, text }: { title: string; text: string | null }) {
  if (text === null) return null
  return (
    <Block title={title}>
      <p className={TEXT}>{text}</p>
    </Block>
  )
}

/** Idea Details: the questionnaire of a request; blocks of the v2 form that are null (old requests) are not rendered. */
export function IdeaDetailsSection({ request }: { request: IdeaRequest }) {
  const frequency = request.frequency
  const { desiredOutcome, dataSources, companyBenefit, priorUsage } = request
  const hasRest = dataSources !== null || companyBenefit !== null || priorUsage !== null
  return (
    <section className="flex flex-col gap-5 rounded-lg border border-border bg-surface p-5 min-[900px]:gap-[22px] min-[900px]:p-6">
      <TextBlock title="Как сейчас" text={request.currentProcess} />
      <dl className="grid grid-cols-2 gap-2.5 min-[900px]:grid-cols-4 min-[900px]:gap-3">
        <Fact label="как часто" value={`${String(frequency.count)} / ${PERIOD_FULL[frequency.period]}`} />
        <Fact label="за один раз" value={`${String(request.minutesPerRun)} мин`} />
        <Fact label="так делают" value={`${String(request.peopleCount)} чел.`} />
        <Fact label="экономии в месяц" value={monthlySavings(request)} accent />
      </dl>
      <TextBlock title="Как хотелось бы" text={desiredOutcome} />
      {desiredOutcome !== null && hasRest ? <hr className="h-px border-0 bg-border" /> : null}
      <TextBlock title="Источники данных" text={dataSources} />
      <TextBlock title="Выгода для компании" text={companyBenefit} />
      {priorUsage ? (
        <Block title="Пользовались раньше похожим решением">
          <div className="flex flex-col items-start gap-2 min-[900px]:flex-row min-[900px]:gap-3">
            <Badge tone="neutral" hideDot className="shrink-0">
              {priorUsage.used ? 'Да' : 'Нет'}
            </Badge>
            {priorUsage.used && priorUsage.details ? <p className={`min-w-0 ${TEXT}`}>{priorUsage.details}</p> : null}
          </div>
        </Block>
      ) : null}
    </section>
  )
}
