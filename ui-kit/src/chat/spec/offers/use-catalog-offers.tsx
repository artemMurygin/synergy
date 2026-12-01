import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { CatalogOffers, CatalogOffersPort } from './types'

type Inflight = { promise: Promise<CatalogOffers>; controller: AbortController; refs: number }

/** Память провайдера: ответы по id и общий запрос на id; ошибка не запоминается. */
class OffersStore {
  private readonly cache = new Map<string, CatalogOffers>()
  private readonly inflight = new Map<string, Inflight>()

  constructor(private readonly port: CatalogOffersPort) {}

  cached(id: string): CatalogOffers | undefined {
    return this.cache.get(id)
  }

  load(id: string, signal: AbortSignal): Promise<CatalogOffers> {
    const hit = this.cache.get(id)
    if (hit) return Promise.resolve(hit)
    let entry = this.inflight.get(id)
    if (!entry) {
      const controller = new AbortController()
      const created: Inflight = {
        controller,
        refs: 0,
        promise: this.port.load(id, { signal: controller.signal }).then(
          (offers) => {
            if (this.inflight.get(id) === created) this.inflight.delete(id)
            this.cache.set(id, offers)
            return offers
          },
          (error: unknown) => {
            if (this.inflight.get(id) === created) this.inflight.delete(id)
            throw error
          },
        ),
      }
      entry = created
      this.inflight.set(id, created)
    }
    const shared = entry
    shared.refs += 1
    return new Promise<CatalogOffers>((resolve, reject) => {
      const onAbort = () => {
        shared.refs -= 1
        if (shared.refs === 0) {
          if (this.inflight.get(id) === shared) this.inflight.delete(id)
          shared.controller.abort()
        }
        reject(new DOMException('Aborted', 'AbortError'))
      }
      if (signal.aborted) {
        onAbort()
        return
      }
      signal.addEventListener('abort', onAbort, { once: true })
      shared.promise.then(
        (offers) => {
          signal.removeEventListener('abort', onAbort)
          resolve(offers)
        },
        (error: unknown) => {
          signal.removeEventListener('abort', onAbort)
          reject(error instanceof Error ? error : new Error('catalog offers request failed'))
        },
      )
    })
  }
}

const StoreContext = createContext<OffersStore | null>(null)

/** Порт загрузки цен и документов для чата; без провайдера кнопок «Цены» и «Документы» нет. */
export function CatalogOffersProvider({ port, children }: { port: CatalogOffersPort; children: ReactNode }) {
  const store = useMemo(() => new OffersStore(port), [port])
  return <StoreContext value={store}>{children}</StoreContext>
}

/** Есть ли в дереве провайдер порта. */
export function useHasCatalogOffers(): boolean {
  return useContext(StoreContext) !== null
}

export type CatalogOffersState =
  | { status: 'idle'; offers: undefined; retry: () => void }
  | { status: 'loading'; offers: undefined; retry: () => void }
  | { status: 'error'; offers: undefined; retry: () => void }
  | { status: 'ready'; offers: CatalogOffers; retry: () => void }

type Settled = { id: string; attempt: number; result: 'error' | CatalogOffers }

/** Цены и документы записи: запрос один раз на id при `enabled`, ответ живёт в памяти провайдера. */
export function useCatalogOffers(id: string | null, enabled: boolean): CatalogOffersState {
  const store = useContext(StoreContext)
  const [attempt, setAttempt] = useState(0)
  const [settled, setSettled] = useState<Settled | null>(null)
  const retry = () => {
    setAttempt((a) => a + 1)
  }

  useEffect(() => {
    if (!store || !id || !enabled || store.cached(id)) return
    const controller = new AbortController()
    store.load(id, controller.signal).then(
      (offers) => {
        if (!controller.signal.aborted) setSettled({ id, attempt, result: offers })
      },
      () => {
        if (!controller.signal.aborted) setSettled({ id, attempt, result: 'error' })
      },
    )
    return () => {
      controller.abort()
    }
  }, [store, id, enabled, attempt])

  if (!store || !id) return { status: 'idle', offers: undefined, retry }
  const cached = store.cached(id)
  if (cached) return { status: 'ready', offers: cached, retry }
  if (!enabled) return { status: 'idle', offers: undefined, retry }
  if (settled?.id === id && settled.attempt === attempt && settled.result === 'error') {
    return { status: 'error', offers: undefined, retry }
  }
  return { status: 'loading', offers: undefined, retry }
}
