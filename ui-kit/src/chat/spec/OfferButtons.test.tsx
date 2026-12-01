import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { OfferButtons } from './OfferButtons'
import { programOffers } from './offers/fixtures'
import { CatalogOffersProvider } from './offers/use-catalog-offers'
import type { CatalogOffersPort } from './offers/types'
import { ThreadActionsContext } from '../thread-context'

function portOf() {
  const load = vi.fn<CatalogOffersPort['load']>(() => Promise.resolve(programOffers()))
  return { port: { load } satisfies CatalogOffersPort, load }
}

describe('OfferButtons', () => {
  it('names the buttons after the record', () => {
    const { port } = portOf()
    render(
      <CatalogOffersProvider port={port}>
        <OfferButtons id="ПРГ-0160" title="Менеджмент" />
      </CatalogOffersProvider>,
    )
    expect(screen.getByRole('button', { name: 'Цены программы «Менеджмент»' }).textContent).toBe('Цены')
    expect(screen.getByRole('button', { name: 'Документы программы «Менеджмент»' }).textContent).toBe('Документы')
  })

  it('names the buttons after a course', () => {
    const { port } = portOf()
    render(
      <CatalogOffersProvider port={port}>
        <OfferButtons id="КРС-0143" title="Excel" />
      </CatalogOffersProvider>,
    )
    expect(screen.getByRole('button', { name: 'Цены курса «Excel»' })).toBeTruthy()
  })

  it('has no buttons without a provider', () => {
    render(<OfferButtons id="ПРГ-0160" title="Менеджмент" />)
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('has no buttons without a valid id', () => {
    const { port } = portOf()
    render(
      <CatalogOffersProvider port={port}>
        <OfferButtons id="БАК-1" title="Менеджмент" subtitle="бакалавриат" />
        <OfferButtons title="Без идентификатора" />
      </CatalogOffersProvider>,
    )
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('takes the id from the subtitle', () => {
    const { port } = portOf()
    render(
      <CatalogOffersProvider port={port}>
        <OfferButtons title="Менеджмент" subtitle="ПРГ-0160, бакалавриат" />
      </CatalogOffersProvider>,
    )
    expect(screen.getAllByRole('button')).toHaveLength(2)
  })

  it('opens the popup on the prices tab', async () => {
    const { port, load } = portOf()
    render(
      <CatalogOffersProvider port={port}>
        <OfferButtons id="ПРГ-0160" title="Менеджмент" />
      </CatalogOffersProvider>,
    )
    expect(load).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: /Цены/ }))
    expect(screen.getByRole('dialog', { name: 'Менеджмент' })).toBeTruthy()
    expect(screen.getByRole('radio', { name: 'Цены' }).getAttribute('aria-checked')).toBe('true')
    expect(await screen.findByText('11 кл., 4 г')).toBeTruthy()
  })

  it('opens the popup on the documents tab', async () => {
    const { port } = portOf()
    render(
      <CatalogOffersProvider port={port}>
        <OfferButtons id="ПРГ-0160" title="Менеджмент" />
      </CatalogOffersProvider>,
    )
    await userEvent.click(screen.getByRole('button', { name: /Документы/ }))
    expect(screen.getByRole('radio', { name: 'Документы' }).getAttribute('aria-checked')).toBe('true')
  })

  it('stays enabled while the agent answers', () => {
    const { port } = portOf()
    render(
      <ThreadActionsContext.Provider value={{ serverRunning: true, offline: true, onRetry: () => undefined, onCancel: () => undefined }}>
        <CatalogOffersProvider port={port}>
          <OfferButtons id="ПРГ-0160" title="Менеджмент" />
        </CatalogOffersProvider>
      </ThreadActionsContext.Provider>,
    )
    for (const button of screen.getAllByRole('button')) expect(button.hasAttribute('disabled')).toBe(false)
  })

  it('returns the focus to the button after closing', async () => {
    const { port } = portOf()
    render(
      <CatalogOffersProvider port={port}>
        <OfferButtons id="ПРГ-0160" title="Менеджмент" />
      </CatalogOffersProvider>,
    )
    const button = screen.getByRole('button', { name: /Цены/ })
    await userEvent.click(button)
    await userEvent.keyboard('{Escape}')
    await waitFor(() => {
      expect(document.activeElement).toBe(button)
    })
  })
})
