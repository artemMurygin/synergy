export type TimerHandle = unknown

export interface ClockPort {
  now(): number
  setTimeout(callback: () => void, ms: number): TimerHandle
  setInterval(callback: () => void, ms: number): TimerHandle
  clear(handle: TimerHandle): void
}
