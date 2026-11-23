import { useEffect, useRef, type RefObject } from 'react'

export const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
const FIELDS = 'input:not([disabled]), select:not([disabled]), textarea:not([disabled])'

/* Stack of open layers (Sheet, Dialog, ConfirmDialog): only the topmost reacts to Esc and Tab. */
const layerStack: symbol[] = []
/* Scroll lock is shared: the original overflow is restored only when the last lock is released, in any unmount order. */
let scrollLocks = 0
let savedOverflow = ''

type FocusTarget = RefObject<HTMLElement | null> | (() => HTMLElement | null)

export interface ModalBehaviorOptions {
  open: boolean
  onClose: () => void
  /** false: Esc does not call onClose */
  dismissible?: boolean
  /** false: body scroll stays untouched */
  lockScroll?: boolean
  /** Receives focus on close when no element (other than body) was active at open time, or it is no longer in the DOM */
  returnFocusFallback?: FocusTarget
}

/* Shared modal behavior: focus move on open, Tab cycle, Esc, body scroll lock, focus return.
   Clicks on the backdrop stay with the component. */
export function useModalBehavior(
  containerRef: RefObject<HTMLElement | null>,
  { open, onClose, dismissible = true, lockScroll = true, returnFocusFallback }: ModalBehaviorOptions
): void {
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose
  const dismissibleRef = useRef(dismissible)
  dismissibleRef.current = dismissible
  const fallbackRef = useRef(returnFocusFallback)
  fallbackRef.current = returnFocusFallback

  useEffect(() => {
    if (!open) return
    const token = Symbol('modal-layer')
    layerStack.push(token)
    const active = document.activeElement
    const opener = active instanceof HTMLElement && active !== document.body ? active : null
    const container = containerRef.current
    if (container) {
      const target = container.querySelector<HTMLElement>('[data-autofocus]') ?? container.querySelector<HTMLElement>(FIELDS) ?? container
      target.focus()
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (layerStack[layerStack.length - 1] !== token) return
      if (event.key === 'Escape') {
        if (dismissibleRef.current) {
          event.stopPropagation()
          onCloseRef.current()
        }
        return
      }
      const box = containerRef.current
      if (event.key !== 'Tab' || !box) return
      const items = Array.from(box.querySelectorAll<HTMLElement>(FOCUSABLE))
      if (items.length === 0) {
        event.preventDefault()
        return
      }
      const first = items[0]
      const last = items[items.length - 1]
      const active = document.activeElement
      if (event.shiftKey && (active === first || active === box)) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && active === last) {
        event.preventDefault()
        first.focus()
      } else if (!box.contains(active)) {
        event.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      const at = layerStack.indexOf(token)
      if (at >= 0) layerStack.splice(at, 1)
      if (opener && opener.isConnected) {
        opener.focus()
        return
      }
      const fb = fallbackRef.current
      const el = typeof fb === 'function' ? fb() : fb?.current
      el?.focus()
    }
  }, [open, containerRef])

  useEffect(() => {
    if (!open || !lockScroll) return
    if (scrollLocks === 0) savedOverflow = document.body.style.overflow
    scrollLocks += 1
    document.body.style.overflow = 'hidden'
    return () => {
      scrollLocks -= 1
      if (scrollLocks === 0) document.body.style.overflow = savedOverflow
    }
  }, [open, lockScroll])
}
