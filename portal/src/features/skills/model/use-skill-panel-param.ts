import { useCallback } from 'react'
import { useLocation, useNavigate, useSearchParams, type To } from 'react-router'

export interface SkillPanelLinkState {
  skillPanel: true
}

const LINK_STATE: SkillPanelLinkState = { skillPanel: true }

export interface SkillPanelParam {
  skillId: string | null
  hrefFor: (id: string) => To
  linkState: SkillPanelLinkState
  close: () => void
}

/** The skill panel lives in the address: `?skill=<id>` on top of the current page and its other params. */
export function useSkillPanelParam(): SkillPanelParam {
  const [params] = useSearchParams()
  const location = useLocation()
  const navigate = useNavigate()
  const skillId = params.get('skill')
  const search = params.toString()
  const pathname = location.pathname
  const openedByLink = (location.state as Partial<SkillPanelLinkState> | null)?.skillPanel === true

  const hrefFor = useCallback(
    (id: string): To => {
      const next = new URLSearchParams(search)
      next.set('skill', id)
      return { pathname, search: `?${next.toString()}` }
    },
    [pathname, search]
  )

  const close = useCallback(() => {
    if (openedByLink) {
      navigate(-1)
      return
    }
    const next = new URLSearchParams(search)
    next.delete('skill')
    const rest = next.toString()
    navigate({ pathname, search: rest ? `?${rest}` : '' }, { replace: true })
  }, [navigate, openedByLink, pathname, search])

  return { skillId, hrefFor, linkState: LINK_STATE, close }
}
