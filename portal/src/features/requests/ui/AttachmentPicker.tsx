import { useState, type DragEvent, type ReactNode } from 'react'
import { formatFileSize } from '@/lib/format'
import { cn } from '@/lib/utils'
import { ACCEPT, MAX_ATTACHMENTS, type RejectedFile } from '../model/attachments'
import type { AttachmentItem } from '../model/use-attachments'

interface AttachmentPickerProps {
  attachments: readonly AttachmentItem[]
  onAdd: (files: File[]) => void
  onRemove: (localId: string) => void
  /** Files refused before the upload (type, size, the 11th file). */
  rejected?: readonly RejectedFile[]
  /** The form is being sent: the zone and «Убрать» are muted. */
  disabled?: boolean
}

function Icon({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className={cn('shrink-0', className)}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {children}
    </svg>
  )
}

const SPREADSHEET = /\.(xlsx|xls|csv)$/i

function FileTypeIcon({ name }: { name: string }) {
  return (
    <Icon className="size-[18px] text-ink-60">
      <path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z" />
      <path d="M14 2v4a2 2 0 0 0 2 2h4" />
      {SPREADSHEET.test(name) ? (
        <>
          <path d="M8 13h2" />
          <path d="M14 13h2" />
          <path d="M8 17h2" />
          <path d="M14 17h2" />
        </>
      ) : (
        <>
          <path d="M10 9H8" />
          <path d="M16 13H8" />
          <path d="M16 17H8" />
        </>
      )}
    </Icon>
  )
}

function pluralFiles(n: number) {
  const mod10 = n % 10
  const mod100 = n % 100
  if (mod10 === 1 && mod100 !== 11) return 'файл'
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return 'файла'
  return 'файлов'
}

function Status({ item }: { item: AttachmentItem }) {
  if (item.state === 'uploading') {
    return (
      <span className="flex items-center gap-1 text-xs text-ink-60">
        <Icon className="size-3.5 animate-spin">
          <path d="M21 12a9 9 0 1 1-6.219-8.56" />
        </Icon>
        {`Загружается… ${String(Math.round(item.progress * 100))}%`}
      </span>
    )
  }
  if (item.state === 'error') {
    return (
      <span className="flex items-start gap-1 text-xs text-brand-red">
        <Icon className="mt-px size-3.5">
          <circle cx="12" cy="12" r="10" />
          <line x1="12" x2="12" y1="8" y2="12" />
          <line x1="12" x2="12.01" y1="16" y2="16" />
        </Icon>
        {item.error}
      </span>
    )
  }
  return (
    <span className="flex items-center gap-1 text-xs text-success">
      <Icon className="size-3.5">
        <circle cx="12" cy="12" r="10" />
        <path d="m9 12 2 2 4-4" />
      </Icon>
      Загружен
    </span>
  )
}

function UploadItem({ item, disabled, onRemove }: { item: AttachmentItem; disabled?: boolean; onRemove: () => void }) {
  const percent = Math.round(item.progress * 100)
  return (
    <li
      className={cn(
        'flex items-center gap-3 rounded-md border bg-surface py-2.5 pr-2 pl-2.5',
        item.state === 'error' ? 'border-brand-red' : 'border-border'
      )}
    >
      {item.previewUrl ? (
        <img src={item.previewUrl} alt="Миниатюра" className="size-9 shrink-0 rounded-sm border border-border object-cover" />
      ) : (
        <span className="flex size-9 shrink-0 items-center justify-center rounded-sm bg-surface-alt">
          <FileTypeIcon name={item.name} />
        </span>
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="truncate text-sm font-medium text-ink">{item.name}</p>
        <div className="flex flex-wrap items-start gap-x-2 gap-y-0.5">
          <span className="text-xs text-ink-60">{formatFileSize(item.sizeBytes)}</span>
          <Status item={item} />
        </div>
        {item.state === 'uploading' ? (
          <div
            role="progressbar"
            aria-label={`Загрузка ${item.name}`}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
            className="h-1 w-full overflow-hidden rounded-pill bg-surface-sunken"
          >
            <div className="h-full rounded-pill bg-brand-red" style={{ width: `${String(percent)}%` }} />
          </div>
        ) : null}
      </div>
      <button
        type="button"
        aria-label="Убрать"
        disabled={disabled}
        onClick={onRemove}
        className="flex h-8 shrink-0 items-center gap-1.5 rounded-md px-2.5 text-[13px] font-semibold text-ink-60 hover:bg-surface-alt focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50"
      >
        <Icon className="size-4">
          <path d="M18 6 6 18" />
          <path d="m6 6 12 12" />
        </Icon>
        <span className="max-[639px]:hidden">Убрать</span>
      </button>
    </li>
  )
}

/** The «Вложения» block of the idea form: counter, drop zone, rejected summary and the file list. */
export function AttachmentPicker({ attachments, onAdd, onRemove, rejected = [], disabled }: AttachmentPickerProps) {
  const [dragging, setDragging] = useState(false)
  const full = attachments.length >= MAX_ATTACHMENTS
  const blocked = Boolean(disabled) || full

  function onDrop(event: DragEvent<HTMLLabelElement>) {
    event.preventDefault()
    setDragging(false)
    if (blocked) return
    const files = Array.from(event.dataTransfer.files)
    if (files.length > 0) onAdd(files)
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-0.5 min-[640px]:flex-row min-[640px]:items-center min-[640px]:gap-x-1.5">
        <span className="text-[13px] font-semibold leading-[1.17] text-ink">Вложения</span>
        <span className="text-xs leading-[1.17] text-ink-40">необязательно: выгрузки, шаблоны, инструкции, скриншоты</span>
        <span className={cn('text-xs leading-[1.17] min-[640px]:ml-auto', full ? 'text-ink' : 'text-ink-60')}>
          {`${String(attachments.length)} из ${String(MAX_ATTACHMENTS)}`}
        </span>
      </div>

      <label
        onDragOver={(event) => {
          event.preventDefault()
          if (!blocked) setDragging(true)
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        className={cn(
          'flex flex-col items-center gap-2 rounded-lg border px-6 py-5 text-center has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring',
          full ? 'border-border bg-surface-sunken' : 'border-border-strong bg-surface-alt',
          blocked ? 'cursor-not-allowed' : 'cursor-pointer',
          disabled && !full && 'opacity-50',
          dragging && 'border-ink'
        )}
      >
        <input
          type="file"
          multiple
          accept={ACCEPT}
          disabled={blocked}
          className="sr-only"
          onChange={(event) => {
            const files = Array.from(event.target.files ?? [])
            event.target.value = ''
            if (files.length > 0) onAdd(files)
          }}
        />
        <span className="flex size-10 items-center justify-center rounded-pill border border-border bg-surface">
          <Icon className="size-[18px] text-ink-60">
            <path d="M12 3v12" />
            <path d="m17 8-5-5-5 5" />
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
          </Icon>
        </span>
        {full ? (
          <>
            <p className="text-sm font-medium text-ink">Прикреплено 10 файлов из 10</p>
            <p className="text-xs text-ink-60">Уберите файл, чтобы добавить другой</p>
          </>
        ) : (
          <>
            <p className="text-sm font-medium text-ink">
              <span className="max-[639px]:hidden">Перетащите файлы сюда или </span>
              <span className="font-semibold text-brand-red">
                <span className="max-[639px]:hidden">выберите на компьютере</span>
                <span className="min-[640px]:hidden">Выбрать файлы</span>
              </span>
            </p>
            <p className="text-xs leading-[1.5] text-ink-60 max-[639px]:hidden">
              Документы: Excel, Word, PDF, CSV, TXT — до 50 МБ
              <br />
              Изображения: PNG, JPG, WEBP — до 20 МБ · не больше 10 файлов
            </p>
            <p className="text-xs leading-[1.5] text-ink-60 min-[640px]:hidden">
              Excel, Word, PDF, CSV, TXT — до 50 МБ
              <br />
              PNG, JPG, WEBP — до 20 МБ
              <br />
              Не больше 10 файлов
            </p>
          </>
        )}
      </label>

      {rejected.length > 0 ? (
        <div className="flex flex-col gap-1.5 rounded-md bg-brand-red-soft px-3.5 py-3">
          <p className="text-[13px] font-semibold text-ink">{`Не прикрепили ${String(rejected.length)} ${pluralFiles(rejected.length)}`}</p>
          {rejected.map((file) => (
            <p key={`${file.name}-${file.reason}`} className="text-xs leading-[1.4] text-ink-80">{`${file.name} — ${file.reason}`}</p>
          ))}
        </div>
      ) : null}

      {attachments.length > 0 ? (
        <ul className="flex flex-col gap-2">
          {attachments.map((item) => (
            <UploadItem key={item.localId} item={item} disabled={disabled} onRemove={() => onRemove(item.localId)} />
          ))}
        </ul>
      ) : null}
    </div>
  )
}
