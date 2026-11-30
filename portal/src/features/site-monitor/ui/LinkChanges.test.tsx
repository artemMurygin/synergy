import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { isHomeHref } from '../model/site-monitor.labels'
import { LinkChanges } from './LinkChanges'

afterEach(cleanup)

const none: never[] = []
const rows = (container: HTMLElement) => [...container.querySelectorAll('[data-kind]')].map((r) => r.textContent)

describe('LinkChanges', () => {
  it('removed and added: text in quotes and a separate monospace address', () => {
    const { container } = render(
      <LinkChanges links={{ pairs: none, removed: [{ text: 'Дизайнер', href: '/a' }], added: [{ text: 'Колледж', href: '/b' }] }} />
    )
    expect(rows(container)).toEqual(['−Ссылка убрана: «Дизайнер»/a', '+Ссылка добавлена: «Колледж»/b'])
    expect(screen.getByText('/a').className).toContain('font-mono')
  })

  it('empty text shows only the address, empty address shows «без адреса»', () => {
    const { container } = render(
      <LinkChanges links={{ pairs: none, removed: [{ text: '', href: '/a' }], added: [{ text: 'Т', href: '' }] }} />
    )
    expect(rows(container)).toEqual(['−Ссылка убрана: /a', '+Ссылка добавлена: «Т»без адреса'])
  })

  it('pair: quoted text, old → new address', () => {
    const { container } = render(<LinkChanges links={{ pairs: [{ text: 'Профессия:', old: '/old', new: '/new' }], removed: none, added: none }} />)
    expect(container.textContent).toBe('«Профессия:»/old→/new')
  })

  it('marks the home page address', () => {
    for (const href of ['/', 'https://synergy.ru', 'https://synergy.ru/', 'https://synergy.ru/?a=1', 'https://synergy.ru#x']) {
      const { unmount } = render(<LinkChanges links={{ pairs: none, removed: [{ text: 'x', href }], added: none }} />)
      expect(screen.getByText(href)).toBeTruthy()
      expect(screen.getByText('главная страница')).toBeTruthy()
      unmount()
    }
    render(<LinkChanges links={{ pairs: none, removed: [{ text: 'x', href: '/about' }], added: none }} />)
    expect(screen.queryByText('главная страница')).toBeNull()
  })

  it('marks the home page in a pair', () => {
    render(<LinkChanges links={{ pairs: [{ text: 'a', old: '/old', new: '/' }], removed: none, added: none }} />)
    expect(screen.getByText('главная страница')).toBeTruthy()
  })

  it('does not change the text and wraps long text and addresses', () => {
    const long = 'Очень'.repeat(60)
    render(<LinkChanges links={{ pairs: none, removed: [{ text: `Слово1Слово2 ${long}`, href: `/${long}` }], added: none }} />)
    const addr = screen.getByText(`/${long}`)
    expect(addr.className).toMatch(/break-(all|words)/)
    expect(screen.getByText(new RegExp(`«Слово1Слово2 ${long}»`))).toBeTruthy()
  })

  it('isHomeHref rejects other addresses', () => {
    expect(isHomeHref('/about')).toBe(false)
    expect(isHomeHref('https://synergy.ru/about')).toBe(false)
    expect(isHomeHref('https://other.ru/')).toBe(false)
    expect(isHomeHref('')).toBe(false)
  })
})
