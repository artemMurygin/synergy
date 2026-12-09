import { useEffect, useState } from 'react'

const secondsLeft = (restartAt: number): number => Math.max(0, Math.ceil((restartAt - Date.now()) / 1000))

/** Целые секунды до restartAt (не меньше 0), обновляется раз в секунду. */
export function useCountdown(restartAt: number): number {
  const [seconds, setSeconds] = useState(() => secondsLeft(restartAt))
  useEffect(() => {
    setSeconds(secondsLeft(restartAt))
    const timer = setInterval(() => {
      setSeconds(secondsLeft(restartAt))
    }, 1000)
    return () => {
      clearInterval(timer)
    }
  }, [restartAt])
  return seconds
}
