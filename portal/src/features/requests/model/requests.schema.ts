import { z } from 'zod'
import { frequencyPeriodSchema, type FrequencyPeriod } from '@/lib/schemas'

export const TITLE_MAX_LENGTH = 200
/** Limits of the backend (ProcessText / DetailText). */
export const PROCESS_TEXT_MAX_LENGTH = 10000
export const DETAIL_TEXT_MAX_LENGTH = 2000

/** Raw values of the idea form: every input is a string until it passes the check. */
export interface RequestFormValues {
  title: string
  currentProcess: string
  desiredOutcome: string
  dataSources: string
  companyBenefit: string
  count: string
  period: string
  minutesPerRun: string
  peopleCount: string
  /** The answer about earlier experience; '' until the user picks one. */
  priorUsage: '' | 'yes' | 'no'
  priorUsageDetails: string
}

export type RequestFormField = keyof RequestFormValues
export type RequestFormErrors = Partial<Record<RequestFormField, string>>

export interface RequestBody {
  title: string
  currentProcess: string
  desiredOutcome: string
  dataSources: string
  companyBenefit: string
  priorUsage: { used: boolean; details?: string }
  frequency: { count: number; period: FrequencyPeriod }
  minutesPerRun: number
  peopleCount: number
  attachmentFileIds: string[]
}

const PRIOR_USAGE_REQUIRED = 'Выберите «Да» или «Нет»'

const text = (empty: string, max: number) =>
  z
    .string()
    .trim()
    .min(1, empty)
    .max(max, `Не длиннее ${String(max)} символов`)

const positiveInteger = (message: string) =>
  z
    .string()
    .trim()
    .regex(/^\d+$/, message)
    .transform(Number)
    .refine((n) => Number.isSafeInteger(n) && n > 0, message)

export const requestFormSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(1, 'Введите название идеи')
      .max(TITLE_MAX_LENGTH, `Название не длиннее ${String(TITLE_MAX_LENGTH)} символов`),
    currentProcess: text('Опишите, как это делается сейчас', PROCESS_TEXT_MAX_LENGTH),
    desiredOutcome: text('Опишите нужный результат', PROCESS_TEXT_MAX_LENGTH),
    dataSources: text('Укажите источники данных', DETAIL_TEXT_MAX_LENGTH),
    companyBenefit: text('Опишите выгоду для компании', DETAIL_TEXT_MAX_LENGTH),
    count: positiveInteger('Укажите целое число больше нуля'),
    period: frequencyPeriodSchema,
    minutesPerRun: positiveInteger('Укажите целое число минут больше нуля'),
    peopleCount: positiveInteger('Укажите целое число людей больше нуля'),
    priorUsage: z.enum(['yes', 'no'], { message: PRIOR_USAGE_REQUIRED }),
    priorUsageDetails: z
      .string()
      .trim()
      .max(DETAIL_TEXT_MAX_LENGTH, `Не длиннее ${String(DETAIL_TEXT_MAX_LENGTH)} символов`)
  })
  .strict()

export type ParsedRequestForm = { ok: true; data: RequestBody } | { ok: false; errors: RequestFormErrors }

/** Checks the form before sending and maps each problem to the field it belongs to. */
export function parseRequestForm(values: RequestFormValues, attachmentFileIds: string[] = []): ParsedRequestForm {
  const parsed = requestFormSchema.safeParse(values)
  const errors: RequestFormErrors = {}
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const field = issue.path[0] as RequestFormField | undefined
      if (field && !errors[field]) errors[field] = field === 'period' ? 'Выберите период' : issue.message
    }
  }
  const details = values.priorUsageDetails.trim()
  if (values.priorUsage === 'yes' && details === '' && !errors.priorUsageDetails) {
    errors.priorUsageDetails = 'Расскажите, где и что'
  }
  if (!parsed.success || Object.keys(errors).length > 0) return { ok: false, errors }
  const { title, currentProcess, desiredOutcome, dataSources, companyBenefit, count, period, minutesPerRun, peopleCount } =
    parsed.data
  return {
    ok: true,
    data: {
      title,
      currentProcess,
      desiredOutcome,
      dataSources,
      companyBenefit,
      priorUsage: parsed.data.priorUsage === 'yes' ? { used: true, details } : { used: false },
      frequency: { count, period },
      minutesPerRun,
      peopleCount,
      attachmentFileIds
    }
  }
}
