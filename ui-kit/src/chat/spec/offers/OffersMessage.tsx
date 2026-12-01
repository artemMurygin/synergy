import type { ComponentType, ReactNode } from 'react'
import type { IconProps } from '../../../icons'

type OffersMessageProps = {
  icon: ComponentType<IconProps>
  title: string
  note: string
  action?: ReactNode
}

/** Пустое состояние попапа: значок, заголовок, пояснение и необязательное действие. */
export function OffersMessage({ icon: Icon, title, note, action }: OffersMessageProps) {
  return (
    <div className="flex flex-col items-start gap-2 py-6">
      <Icon size={20} className="text-ink-40" />
      <p className="font-sans text-sm leading-[1.35] font-semibold text-ink">{title}</p>
      <p className="text-[13px] leading-[1.4] text-ink-60">{note}</p>
      {action}
    </div>
  )
}
