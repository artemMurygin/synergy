import { useEffect, useState } from 'react'
import { getUpdateState, onUpdateStateChanged, type UpdateStateView } from './update.api'

const IDLE: UpdateStateView = { status: 'idle' }

/** Состояние обновления из main: начальное чтение getState + push onStateChanged. */
export function useUpdateState(): UpdateStateView {
  const [state, setState] = useState<UpdateStateView>(IDLE)
  useEffect(() => {
    let pushed = false
    let active = true
    const off = onUpdateStateChanged((next) => {
      pushed = true
      setState(next)
    })
    getUpdateState()
      .then((initial) => {
        if (active && !pushed) setState(initial)
      })
      .catch(() => undefined)
    return () => {
      active = false
      off()
    }
  }, [])
  return state
}
