import { ChipRadioGroup } from '@/components/ui/chip-radio-group'
import { Textarea } from '@/components/ui/textarea'

export type PriorUsageValue = '' | 'yes' | 'no'

interface PriorUsageFieldProps {
  value: PriorUsageValue
  details: string
  errors: { priorUsage?: string; priorUsageDetails?: string }
  onChange: (next: { value: PriorUsageValue; details: string }) => void
}

const OPTIONS = [
  { value: 'yes', label: 'Да' },
  { value: 'no', label: 'Нет' }
]

/** The question about earlier experience: «Да» / «Нет» and, after «Да», where and what. */
export function PriorUsageField({ value, details, errors, onChange }: PriorUsageFieldProps) {
  return (
    <div className="flex flex-col gap-3">
      <fieldset className="flex flex-col gap-3">
        <legend className="mb-3 text-[13px] font-semibold leading-[1.17] text-ink">
          Пользовались ли раньше похожим решением или было ли оно уже где-то реализовано?
        </legend>
        <ChipRadioGroup
          name="priorUsage"
          label="Прежний опыт"
          options={OPTIONS}
          value={value}
          // «Нет» drops the details: they must never be sent for it
          onChange={(next) => onChange({ value: next as PriorUsageValue, details: next === 'yes' ? details : '' })}
        />
        {errors.priorUsage ? (
          <div className="flex items-center gap-1.5 text-brand-red">
            <svg aria-hidden="true" viewBox="0 0 24 24" className="size-3.5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="10" />
              <line x1="12" x2="12" y1="8" y2="12" />
              <line x1="12" x2="12.01" y1="16" y2="16" />
            </svg>
            <p id="prior-usage-error" className="text-xs leading-[1.17]">
              {errors.priorUsage}
            </p>
          </div>
        ) : null}
      </fieldset>
      {value === 'yes' ? (
        <Textarea
          label="Где и что"
          hint="где видели и что оно умело"
          className="min-h-[100px] field-sizing-content min-[640px]:h-[88px] min-[640px]:min-h-0 min-[640px]:field-sizing-fixed"
          value={details}
          error={errors.priorUsageDetails}
          onChange={(e) => onChange({ value: 'yes', details: e.target.value })}
        />
      ) : null}
    </div>
  )
}
