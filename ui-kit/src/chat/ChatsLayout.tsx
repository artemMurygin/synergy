import type { ReactNode } from 'react'
import { useLayoutMode } from '../layout/layout-mode'
import { cn } from '../lib/cn'

export type ChatsLayoutProps = {
  list: ReactNode
  chat: ReactNode
  /** Список скрыт: чат занимает всё место (desktop/tablet). */
  listHidden?: boolean
  /** Какой экран показан в mobile. */
  mobileScreen?: 'list' | 'chat'
}

const PANEL = 'overflow-hidden rounded-[20px] bg-surface shadow-panel'

/** Раскладка экрана чатов (VHpuS, b4IMkD): две белые панели; в mobile один экран. */
/**
 * The top bar floats over the feed, so scroll areas of the chat start below it. Areas inside a
 * dialog (the quick search sheet) are not part of the feed and keep their own spacing.
 */
const FEED_INSET_TOP = '[&_.overflow-y-auto:not([role=dialog]_*)]:pt-[76px]'
const FEED_INSET_TOP_SEARCH = 'has-[[role=search]]:[&_.overflow-y-auto:not([role=dialog]_*)]:pt-[140px]'

export function ChatsLayout({ list, chat, listHidden = false, mobileScreen = 'chat' }: ChatsLayoutProps) {
  const mode = useLayoutMode()

  const mobile = mode === 'mobile'
  // One tree for every mode: the chat stays mounted (the draft, uploads, refs survive a change of
  // the mode and a trip to the list); on mobile the inactive screen is hidden, not unmounted.
  return (
    <div
      className={cn(
        'flex h-full w-full overflow-hidden text-ink',
        mobile ? 'flex-col bg-surface' : 'gap-2.5',
      )}
    >
      {mobile ? (
        mobileScreen === 'list' ? (
          // The top bar floats over the screen (transparent): the list starts below it.
          <div className="relative flex min-h-0 flex-1 flex-col pt-16">{list}</div>
        ) : null
      ) : (
        !listHidden && (
          <aside
            aria-label="Список чатов"
            className={cn('h-full shrink-0', PANEL, mode === 'desktop' ? 'w-75' : 'w-62')}
          >
            {list}
          </aside>
        )
      )}
      <main
        hidden={mobile && mobileScreen === 'list'}
        className={cn(
          'flex min-w-0 flex-1 flex-col',
          // On mobile the top bar floats over the feed: the feed scrolls under it and starts below it.
          mobile
            ? cn('relative min-h-0 overflow-hidden', FEED_INSET_TOP)
            : cn(
                'relative h-full',
                PANEL,
                // Desktop/tablet: the header and the search bar float over the feed (transparent),
                // the feed scrolls under them and starts below them.
                '[&_header]:absolute [&_header]:inset-x-0 [&_header]:top-0 [&_header]:z-20',
                '[&_[role=search]]:absolute [&_[role=search]]:inset-x-0 [&_[role=search]]:top-16 [&_[role=search]]:z-20',
                FEED_INSET_TOP,
                FEED_INSET_TOP_SEARCH,
              ),
          mobile && mobileScreen === 'list' && 'hidden',
        )}
      >
        {chat}
      </main>
    </div>
  )
}
