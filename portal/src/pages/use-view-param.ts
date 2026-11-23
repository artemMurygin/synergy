import { useCallback } from 'react'
import { useSearchParams } from 'react-router'

export type PageView = 'skills' | 'agents'

/** The page view lives in the address: `?view=agents`; no parameter or an unknown value means `skills`. */
export function useViewParam(options?: { onChange?: () => void }): { view: PageView; setView: (view: PageView) => void } {
  const [params, setParams] = useSearchParams()
  const view: PageView = params.get('view') === 'agents' ? 'agents' : 'skills'
  const onChange = options?.onChange
  const setView = useCallback(
    (next: PageView) => {
      const copy = new URLSearchParams(params)
      if (next === 'agents') copy.set('view', 'agents')
      else copy.delete('view')
      setParams(copy, { replace: false })
      onChange?.()
    },
    [params, setParams, onChange]
  )
  return { view, setView }
}
