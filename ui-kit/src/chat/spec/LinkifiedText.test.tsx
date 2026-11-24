import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { LinkifiedText } from './LinkifiedText'

describe('LinkifiedText', () => {
  it('ссылка: href, target, rel, title, подпись и классы', () => {
    render(<LinkifiedText text="План: https://drive.google.com/a/b." />)
    const link = screen.getByRole('link')
    expect(link.getAttribute('href')).toBe('https://drive.google.com/a/b')
    expect(link.getAttribute('target')).toBe('_blank')
    expect(link.getAttribute('rel')).toBe('noopener noreferrer')
    expect(link.getAttribute('title')).toBe('https://drive.google.com/a/b')
    expect(link.textContent).toBe('drive.google.com/a/b')
    expect(link.className).toContain('text-info')
    expect(link.className).toContain('underline')
    expect(link.className).toContain('break-all')
  })

  it('текст вокруг остаётся текстом', () => {
    const { container } = render(<LinkifiedText text="План: https://a.ru/x." />)
    expect(container.textContent).toBe('План: a.ru/x.')
  })

  it('HTML показывается как текст', () => {
    const { container } = render(<LinkifiedText text={'<b>жирный</b> https://a.ru'} />)
    expect(container.querySelector('b')).toBeNull()
    expect(container.textContent).toContain('<b>жирный</b>')
  })

  it('javascript: не становится ссылкой', () => {
    render(<LinkifiedText text="javascript:alert(1)" />)
    expect(screen.queryByRole('link')).toBeNull()
  })
})
