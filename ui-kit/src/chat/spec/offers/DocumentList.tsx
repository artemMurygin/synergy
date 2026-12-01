import { ExternalLink, FileText } from '../../../icons'
import { OffersMessage } from './OffersMessage'
import type { CatalogDocument } from './types'

const CARD = 'flex h-full items-center gap-3 rounded-md border border-border bg-surface px-3 py-2.5'

function Body({ document }: { document: CatalogDocument }) {
  return (
    <>
      <FileText size={18} className="shrink-0 text-info" />
      <span className="flex min-w-0 flex-1 flex-col gap-px">
        <span className="text-[13px] leading-[1.35] font-semibold break-words text-ink">{document.title}</span>
        {document.note ? <span className="text-xs leading-[1.35] break-words text-ink-60">{document.note}</span> : null}
      </span>
    </>
  )
}

/** Документ записи: со ссылкой — открывается в новом окне, без ссылки — текстом. */
export function DocumentLink({ document }: { document: CatalogDocument }) {
  if (document.url === null) {
    return (
      <div className={CARD}>
        <Body document={document} />
      </div>
    )
  }
  return (
    <a
      href={document.url}
      target="_blank"
      rel="noopener noreferrer"
      className={`${CARD} outline-none hover:bg-surface-alt focus-visible:ring-2 focus-visible:ring-brand-red/40`}
    >
      <Body document={document} />
      <ExternalLink size={14} className="shrink-0 text-ink-40" />
    </a>
  )
}

export function DocumentList({ documents }: { documents: CatalogDocument[] }) {
  if (documents.length === 0) {
    return (
      <OffersMessage
        icon={FileText}
        title="Документов в каталоге нет"
        note="Учебный план и презентация к этой записи не приложены."
      />
    )
  }
  return (
    <ul className="flex flex-col gap-2">
      {documents.map((document, index) => (
        <li key={`${document.kind}-${String(index)}`}>
          <DocumentLink document={document} />
        </li>
      ))}
    </ul>
  )
}
