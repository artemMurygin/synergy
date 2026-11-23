import { useEffect, useState, type ReactNode } from 'react'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { formatFileSize } from '@/lib/format'
import type { RequestAttachment } from '@/lib/schemas'
import { useDeleteRequestAttachment } from '../model/use-delete-request-attachment'
import { useDownloadAttachment } from '../model/use-download-attachment'

type IconName = 'file-spreadsheet' | 'file-text' | 'image' | 'file-x' | 'download' | 'trash-2' | 'loader-circle'

const PATHS: Record<IconName, ReactNode> = {
  'file-spreadsheet': (
    <>
      <path d="M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z" />
      <path d="M14 2v5a1 1 0 0 0 1 1h5" />
      <path d="M8 13h2" />
      <path d="M14 13h2" />
      <path d="M8 17h2" />
      <path d="M14 17h2" />
    </>
  ),
  'file-text': (
    <>
      <path d="M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z" />
      <path d="M14 2v5a1 1 0 0 0 1 1h5" />
      <path d="M10 9H8" />
      <path d="M16 13H8" />
      <path d="M16 17H8" />
    </>
  ),
  image: (
    <>
      <rect width="18" height="18" x="3" y="3" rx="2" ry="2" />
      <circle cx="9" cy="9" r="2" />
      <path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21" />
    </>
  ),
  'file-x': (
    <>
      <path d="M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z" />
      <path d="M14 2v5a1 1 0 0 0 1 1h5" />
      <path d="m14.5 12.5-5 5" />
      <path d="m9.5 12.5 5 5" />
    </>
  ),
  download: (
    <>
      <path d="M12 15V3" />
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <path d="m7 10 5 5 5-5" />
    </>
  ),
  'trash-2': (
    <>
      <path d="M10 11v6" />
      <path d="M14 11v6" />
      <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
      <path d="M3 6h18" />
      <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
    </>
  ),
  'loader-circle': <path d="M21 12a9 9 0 1 1-6.219-8.56" />
}

function Icon({ name, size, className }: { name: IconName; size: number; className?: string }) {
  return (
    <svg
      aria-hidden="true"
      data-icon={name}
      viewBox="0 0 24 24"
      width={size}
      height={size}
      className={`shrink-0 ${name === 'loader-circle' ? 'animate-spin ' : ''}${className ?? ''}`}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {PATHS[name]}
    </svg>
  )
}

const SPREADSHEET = /\.(xlsx|xls|csv)$/i

function fileIcon(attachment: RequestAttachment): IconName {
  if (attachment.kind === 'image') return 'image'
  return SPREADSHEET.test(attachment.name) ? 'file-spreadsheet' : 'file-text'
}

const ICON_BUTTON =
  'inline-flex size-8 shrink-0 items-center justify-center rounded-md text-ink-60 hover:bg-surface-sunken focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:text-ink-40'

function Notice({ title, text }: { title: string; text: string }) {
  return (
    <div role="alert" className="flex items-start gap-2.5 rounded-md bg-brand-red-soft px-3.5 py-3">
      <svg aria-hidden="true" viewBox="0 0 24 24" width={18} height={18} className="shrink-0 text-brand-red" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="10" />
        <path d="m15 9-6 6" />
        <path d="m9 9 6 6" />
      </svg>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="break-words text-[13px] leading-[15px] font-semibold text-ink">{title}</p>
        {text ? <p className="text-xs leading-[1.4] text-ink-80">{text}</p> : null}
      </div>
    </div>
  )
}

export interface RequestAttachmentListProps {
  requestId: string
  attachments: readonly RequestAttachment[]
  /** Only the author of the request may delete files. */
  canDelete: boolean
}

/** Attachments card of the request screen: download for everybody, delete for the author. */
export function RequestAttachmentList({ requestId, attachments, canDelete }: RequestAttachmentListProps) {
  const downloads = useDownloadAttachment(requestId)
  const deletion = useDeleteRequestAttachment(requestId)
  const [confirm, setConfirm] = useState<RequestAttachment | null>(null)
  const [gone, setGone] = useState<readonly string[]>([])
  const downloadError = downloads.error

  useEffect(() => {
    if (downloadError?.kind === 'deleted') {
      const id = downloadError.fileId
      setGone((ids) => (ids.includes(id) ? ids : [...ids, id]))
    }
  }, [downloadError])

  if (attachments.length === 0) return null

  const failed = downloadError?.kind === 'failed' ? downloadError : null

  return (
    <section aria-labelledby="request-attachments" className="flex flex-col gap-3.5 rounded-lg border border-border bg-surface p-5 min-[900px]:p-6">
      <div className="flex items-center gap-2">
        <h2 id="request-attachments" className="text-[13px] font-bold leading-[15px] text-ink">
          Вложения
        </h2>
        <span className="text-[13px] leading-[15px] font-semibold text-ink-60">{attachments.length}</span>
      </div>
      {failed ? <Notice title={failed.message} text="Проверьте соединение и нажмите «Скачать» ещё раз." /> : null}
      {deletion.error ? <Notice title={deletion.error.title} text={deletion.error.text} /> : null}
      <ul className="flex flex-col gap-2">
        {attachments.map((attachment) => {
          const { fileId, name } = attachment
          const isGone = attachment.status === 'deleted' || gone.includes(fileId)
          const preparing = downloads.pendingFileId === fileId
          const removing = deletion.pendingFileId === fileId
          const size = formatFileSize(attachment.sizeBytes)
          const caption = isGone
            ? `${size} · файл удалён, скачать нельзя`
            : removing
              ? `${size} · удаляем…`
              : preparing
                ? 'готовим скачивание…'
                : size
          return (
            <li
              key={fileId}
              className={`flex items-center gap-3 rounded-md py-2.5 pr-2 pl-3.5 ${isGone ? 'border border-border bg-surface' : 'bg-surface-alt'}`}
            >
              <Icon name={isGone ? 'file-x' : fileIcon(attachment)} size={20} className={isGone ? 'text-ink-40' : 'text-ink-60'} />
              <div className="flex min-w-0 flex-1 flex-col gap-px">
                <span className={`break-words text-sm leading-4 font-medium ${isGone || removing ? 'text-ink-60' : 'text-ink'}`}>{name}</span>
                <span className={`text-xs leading-[14px] ${isGone ? 'text-brand-red' : 'text-ink-60'}`}>{caption}</span>
              </div>
              {isGone ? null : (
                <button
                  type="button"
                  aria-label="Скачать"
                  disabled={preparing || removing}
                  onClick={() => void downloads.download(fileId, name)}
                  className={ICON_BUTTON}
                >
                  <Icon name={preparing ? 'loader-circle' : 'download'} size={18} />
                </button>
              )}
              {canDelete ? (
                <button type="button" aria-label="Удалить" disabled={removing} onClick={() => setConfirm(attachment)} className={ICON_BUTTON}>
                  <Icon name={removing ? 'loader-circle' : 'trash-2'} size={18} />
                </button>
              ) : null}
            </li>
          )
        })}
      </ul>
      <ConfirmDialog
        open={confirm !== null}
        title={`Удалить «${confirm?.name ?? ''}»?`}
        description="Файл удалится из заявки и из хранилища — разработчик его тоже больше не увидит. Вернуть файл или добавить другой в поданную заявку нельзя."
        confirmLabel="Удалить"
        icon={<Icon name="trash-2" size={22} />}
        actionFirstOnNarrow
        onCancel={() => setConfirm(null)}
        onConfirm={() => {
          if (confirm) void deletion.remove(confirm.fileId, confirm.name)
          setConfirm(null)
        }}
      />
    </section>
  )
}
