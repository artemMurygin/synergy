import { useEffect, useState } from 'react'

/** Целые секунды до restartAt (не меньше 0), обновляется раз в секунду. */
export function useCountdown(restartAt: number): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => {
      setNow(Date.now())
    }, 1000)
    return () => {
      clearInterval(timer)
    }
  }, [restartAt])
  return Math.max(0, Math.ceil((restartAt - now) / 1000))
}
