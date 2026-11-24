import { useLayoutEffect, useRef, useState, type RefObject } from 'react'

export type Overflow<T extends HTMLElement> = {
  ref: RefObject<T | null>
  overflowing: boolean
}

/** Whether the content of the element is taller than its box (clamped text); re-measured on resize and when `dep` changes. */
export function useOverflow<T extends HTMLElement = HTMLElement>(dep?: unknown): Overflow<T> {
  const ref = useRef<T | null>(null)
  const [overflowing, setOverflowing] = useState(false)

  useLayoutEffect(() => {
    const element = ref.current
    if (element === null) return
    const measure = () => {
      setOverflowing(element.scrollHeight > element.clientHeight)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => {
      observer.disconnect()
    }
  }, [dep])

  return { ref, overflowing }
}
