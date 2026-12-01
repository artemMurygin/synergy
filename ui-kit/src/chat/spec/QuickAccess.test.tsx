import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { courseOffers, noPrices, programOffers } from './offers/fixtures'
import { CatalogOffersProvider } from './offers/use-catalog-offers'
import type { CatalogOffersPort } from './offers/types'
import { QuickAccess } from './QuickAccess'

const ID = { id: 'ПРГ-0160', title: 'Предпринимательство', subtitle: 'ПРГ-0160, бакалавриат' }

function renderQuick(offers: Parameters<typeof QuickAccess>[0]['offers']) {
  const load = vi.fn<CatalogOffersPort['load']>(() => Promise.resolve(programOffers()))
  return render(
    <CatalogOffersProvider port={{ load }}>
      <QuickAccess offers={offers} {...ID} />
    </CatalogOffersProvider>,
  )
}

describe('QuickAccess', () => {
  it('shows documents as links and the price range', () => {
    renderQuick(programOffers())
    const link = screen.getByRole('link', { name: /Учебный план/ })
    expect(link.getAttribute('href')).toBe('https://example.com/plan.pdf')
    expect(screen.getByText('Презентация')).toBeTruthy()
    expect(screen.getByText('180 000–460 000 ₽')).toBeTruthy()
    expect(screen.getByText('в год, первый год')).toBeTruthy()
  })

  it('shows a single price and the course period', () => {
    renderQuick(courseOffers({ priceRange: { min: 226590, max: 226590, period: 'course' } }))
    expect(screen.getByText('226 590 ₽')).toBeTruthy()
    expect(screen.getByText('за курс')).toBeTruthy()
  })

  it('opens the popup on the prices tab from «Все цены»', async () => {
    renderQuick(programOffers())
    await userEvent.click(screen.getByRole('button', { name: /Все цены/ }))
    expect(await screen.findByRole('dialog', { name: 'Предпринимательство' })).toBeTruthy()
    expect(screen.getByRole('radio', { name: 'Цены' }).getAttribute('aria-checked')).toBe('true')
  })

  it('has no price block without a price range and no documents block without documents', () => {
    renderQuick(programOffers({ priceRange: null, documents: [] }))
    expect(screen.queryByRole('button', { name: /Все цены/ })).toBeNull()
    expect(screen.queryByRole('link')).toBeNull()
  })

  it('renders nothing for a record without prices and documents', () => {
    const { container } = renderQuick(noPrices)
    expect(container.firstChild).toBeNull()
  })

  it('shows a document without a link as text', () => {
    renderQuick(programOffers({ documents: [{ kind: 'curriculum', title: 'Учебный план', note: null, url: null }] }))
    expect(screen.getByText('Учебный план')).toBeTruthy()
    expect(screen.queryByRole('link')).toBeNull()
  })
})
