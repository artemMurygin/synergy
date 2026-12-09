import type { BackendUrl } from './backend-url'

// Current backend address, switchable at runtime
export class BackendEndpoint {
  private current: string
  private readonly listeners = new Set<(url: string) => void>()

  constructor(initial: BackendUrl) {
    this.current = initial.value
  }

  get(): string {
    return this.current
  }

  // true when the address changed (subscribers are notified only then)
  set(url: BackendUrl): boolean {
    if (url.value === this.current) return false
    this.current = url.value
    for (const listener of [...this.listeners]) listener(this.current)
    return true
  }

  onChange(listener: (url: string) => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }
}
