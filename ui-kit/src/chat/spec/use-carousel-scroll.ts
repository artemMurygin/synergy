import { useCallback, useEffect, useState } from 'react'

export type CarouselScroll = {
  /** Number of the card nearest to the start of the strip (from 0). */
  index: number
  total: number
  canPrev: boolean
  canNext: boolean
  prev: () => void
  next: () => void
  /** Ref of the scrolling strip; its children are the cards. */
  setStrip: (element: HTMLDivElement | null) => void
}

const EDGE = 1

type Measured = { index: number; canPrev: boolean; canNext: boolean }

function cardsOf(strip: HTMLElement): HTMLElement[] {
  return Array.from(strip.children).filter((child): child is HTMLElement => child instanceof HTMLElement)
}

function measure(strip: HTMLElement): Measured {
  const cards = cardsOf(strip)
  const canPrev = strip.scrollLeft > EDGE
  const canNext = strip.scrollLeft + strip.clientWidth < strip.scrollWidth - EDGE
  if (cards.length === 0) return { index: 0, canPrev, canNext }
  if (!canNext && canPrev) return { index: cards.length - 1, canPrev, canNext }
  const origin = cards[0]?.offsetLeft ?? 0
  let index = 0
  let best = Infinity
  cards.forEach((card, position) => {
    const distance = Math.abs(card.offsetLeft - origin - strip.scrollLeft)
    if (distance < best) {
      best = distance
      index = position
    }
  })
  return { index, canPrev, canNext }
}

/** Position of a scroll-snap strip of `total` cards: the current card, the edges, the jumps to the neighbours. */
export function useCarouselScroll(total: number): CarouselScroll {
  const [strip, setStrip] = useState<HTMLDivElement | null>(null)
  const [state, setState] = useState<Measured>({ index: 0, canPrev: false, canNext: total > 1 })

  const update = useCallback(() => {
    if (strip === null) return
    const next = measure(strip)
    setState((prev) =>
      prev.index === next.index && prev.canPrev === next.canPrev && prev.canNext === next.canNext ? prev : next,
    )
  }, [strip])

  useEffect(() => {
    if (strip === null) return
    strip.addEventListener('scroll', update, { passive: true })
    const observer = new ResizeObserver(update)
    observer.observe(strip)
    return () => {
      strip.removeEventListener('scroll', update)
      observer.disconnect()
    }
  }, [strip, update])

  const goTo = (position: number) => {
    if (strip === null || position < 0) return
    const cards = cardsOf(strip)
    const target = cards[position]
    if (target === undefined) return
    strip.scrollTo({ left: target.offsetLeft - (cards[0]?.offsetLeft ?? 0), behavior: 'smooth' })
  }

  const index = Math.min(state.index, Math.max(total - 1, 0))
  return {
    index,
    total,
    canPrev: state.canPrev,
    canNext: state.canNext,
    prev: () => {
      if (state.canPrev) goTo(index - 1)
    },
    next: () => {
      if (state.canNext) goTo(index + 1)
    },
    setStrip,
  }
}
