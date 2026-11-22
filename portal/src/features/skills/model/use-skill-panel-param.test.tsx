import { act, cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter, useLocation, useNavigate } from 'react-router'
import { afterEach, describe, expect, it } from 'vitest'
import { useSkillPanelParam } from './use-skill-panel-param'

type Panel = ReturnType<typeof useSkillPanelParam>
let panel: Panel
let nav: ReturnType<typeof useNavigate>

function Probe() {
  panel = useSkillPanelParam()
  nav = useNavigate()
  const location = useLocation()
  return <output data-testid="loc">{location.pathname + location.search}</output>
}

function mount(entry: string) {
  render(
    <MemoryRouter initialEntries={[entry]}>
      <Probe />
    </MemoryRouter>
  )
}
const loc = () => screen.getByTestId('loc').textContent

afterEach(cleanup)

describe('useSkillPanelParam', () => {
  it('skillId is the ?skill value or null, a malformed id is returned as is', () => {
    mount('/roadmap?view=agents')
    expect(panel.skillId).toBeNull()
  })

  it('returns a malformed id untouched', () => {
    mount('/skills?skill=not-a-uuid')
    expect(panel.skillId).toBe('not-a-uuid')
  })

  it('hrefFor keeps pathname and other params and adds skill', () => {
    mount('/skills?view=agents&page=2')
    const href = panel.hrefFor('s1') as { pathname: string; search: string }
    const params = new URLSearchParams(href.search)
    expect(href.pathname).toBe('/skills')
    expect(params.get('view')).toBe('agents')
    expect(params.get('page')).toBe('2')
    expect(params.get('skill')).toBe('s1')
  })

  it('hrefFor replaces the skill of an already open panel', () => {
    mount('/skills?skill=old&view=agents')
    const params = new URLSearchParams((panel.hrefFor('new') as { search: string }).search)
    expect(params.getAll('skill')).toEqual(['new'])
    expect(params.get('view')).toBe('agents')
  })

  it('linkState carries the panel mark', () => {
    mount('/skills')
    expect(panel.linkState).toEqual({ skillPanel: true })
  })

  it('opened by a link: close goes back, the address has no skill and back does not reopen the panel', () => {
    mount('/roadmap?view=agents')
    act(() => nav(panel.hrefFor('s1'), { state: panel.linkState }))
    expect(loc()).toBe('/roadmap?view=agents&skill=s1')
    act(() => panel.close())
    expect(loc()).toBe('/roadmap?view=agents')
    expect(panel.skillId).toBeNull()
    act(() => nav(-1))
    expect(loc()).toBe('/roadmap?view=agents')
  })

  it('direct link: close removes skill with replace, other params stay', () => {
    mount('/skills?view=agents&skill=s1')
    act(() => panel.close())
    expect(loc()).toBe('/skills?view=agents')
    // replaced, not pushed: going back leaves nothing to return to
    act(() => nav(-1))
    expect(loc()).toBe('/skills?view=agents')
  })
})
