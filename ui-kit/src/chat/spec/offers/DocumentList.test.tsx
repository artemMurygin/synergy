import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { DocumentList } from './DocumentList'
import type { CatalogDocument } from './types'

const plan: CatalogDocument = { kind: 'curriculum', title: 'Учебный план', note: 'Предпринимательство', url: 'https://example.com/plan.pdf' }
const slides: CatalogDocument = { kind: 'product_presentation', title: 'Презентация', note: null, url: null }

describe('DocumentList', () => {
  it('opens a document with a link in a new window', () => {
    render(<DocumentList documents={[plan]} />)
    const link = screen.getByRole('link', { name: /Учебный план/ })
    expect(link.getAttribute('href')).toBe('https://example.com/plan.pdf')
    expect(link.getAttribute('target')).toBe('_blank')
    expect(link.getAttribute('rel')).toContain('noopener')
    expect(link.getAttribute('rel')).toContain('noreferrer')
    expect(link.textContent).toContain('Предпринимательство')
  })

  it('shows a document without a link as text', () => {
    render(<DocumentList documents={[slides]} />)
    expect(screen.queryByRole('link')).toBeNull()
    expect(screen.getByText('Презентация')).toBeTruthy()
  })

  it('lists documents in order', () => {
    render(<DocumentList documents={[plan, slides]} />)
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      expect.stringContaining('Учебный план'),
      expect.stringContaining('Презентация'),
    ])
  })

  it('tells that the catalog has no documents', () => {
    render(<DocumentList documents={[]} />)
    expect(screen.getByText('Документов в каталоге нет')).toBeTruthy()
    expect(screen.queryByRole('list')).toBeNull()
  })
})
