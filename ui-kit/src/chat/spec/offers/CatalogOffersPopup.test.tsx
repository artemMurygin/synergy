import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { LayoutModeProvider, type LayoutMode } from '../../../layout/layout-mode'
import { CatalogOffersPopup } from './CatalogOffersPopup'
import { courseOffers, programOffers } from './fixtures'
import { CatalogOffersError, type CatalogOffers, type CatalogOffersPort, type OffersTab } from './types'
import { CatalogOffersProvider } from './use-catalog-offers'

const SUBTITLE = 'ПРГ-0160, бакалавриат, Менеджмент 38.03.02'

function Harness({ port, tab = 'prices', mode = 'desktop', startOpen = true }: { port: CatalogOffersPort; tab?: OffersTab; mode?: LayoutMode | null; startOpen?: boolean }) {
  const [open, setOpen] = useState(startOpen)
  const popup = (
    <>
      <button type="button" onClick={() => { setOpen(true) }}>
        Открыть
      </button>
      <CatalogOffersPopup id="ПРГ-0160" title="Предпринимательство" subtitle={SUBTITLE} initialTab={tab} open={open} onOpenChange={setOpen} />
    </>
  )
  return (
    <CatalogOffersProvider port={port}>
      {mode === null ? popup : <LayoutModeProvider mode={mode}>{popup}</LayoutModeProvider>}
    </CatalogOffersProvider>
  )
}

function portOf(result: () => Promise<CatalogOffers>) {
  const load = vi.fn<CatalogOffersPort['load']>(() => result())
  return { port: { load } satisfies CatalogOffersPort, load }
}

describe('CatalogOffersPopup', () => {
  it('shows the title, the subtitle and the prices after loading', async () => {
    const { port } = portOf(() => Promise.resolve(programOffers()))
    render(<Harness port={port} />)
    expect(screen.getByRole('dialog', { name: 'Предпринимательство' })).toBeTruthy()
    expect(screen.getByText(SUBTITLE)).toBeTruthy()
    expect(await screen.findByText('11 кл., 4 г')).toBeTruthy()
  })

  it('shows a skeleton while loading', () => {
    const { port } = portOf(() => new Promise<CatalogOffers>(() => undefined))
    render(<Harness port={port} />)
    expect(screen.getByRole('status', { name: 'Загрузка' })).toBeTruthy()
  })

  it('starts on the tab of the pressed button', async () => {
    const { port } = portOf(() => Promise.resolve(programOffers()))
    render(<Harness port={port} tab="documents" />)
    expect(await screen.findByRole('link', { name: /Учебный план/ })).toBeTruthy()
    expect(screen.getByRole('radio', { name: 'Документы' }).getAttribute('aria-checked')).toBe('true')
    expect(screen.queryByText('11 кл., 4 г')).toBeNull()
  })

  it('switches tabs without a new request', async () => {
    const { port, load } = portOf(() => Promise.resolve(programOffers()))
    render(<Harness port={port} />)
    await screen.findByText('11 кл., 4 г')
    await userEvent.click(screen.getByRole('radio', { name: 'Документы' }))
    expect(screen.getByRole('link', { name: /Учебный план/ })).toBeTruthy()
    await userEvent.click(screen.getByRole('radio', { name: 'Цены' }))
    expect(screen.getByText('11 кл., 4 г')).toBeTruthy()
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('shows the error with a retry that requests again', async () => {
    let fail = true
    const { port, load } = portOf(() => (fail ? Promise.reject(new CatalogOffersError('boom')) : Promise.resolve(programOffers())))
    render(<Harness port={port} />)
    expect(await screen.findByText('Не удалось загрузить цены')).toBeTruthy()
    fail = false
    await userEvent.click(screen.getByRole('button', { name: 'Повторить' }))
    expect(await screen.findByText('11 кл., 4 г')).toBeTruthy()
    expect(load).toHaveBeenCalledTimes(2)
  })

  it('names the documents in the error of the documents tab', async () => {
    const { port } = portOf(() => Promise.reject(new CatalogOffersError('boom')))
    render(<Harness port={port} tab="documents" />)
    expect(await screen.findByText('Не удалось загрузить документы')).toBeTruthy()
  })

  it('shows the empty state when there are no prices', async () => {
    const { port } = portOf(() => Promise.resolve(programOffers({ offers: [], priceRange: null })))
    render(<Harness port={port} />)
    expect(await screen.findByText('Цен в каталоге нет')).toBeTruthy()
  })

  it('shows the empty state when there are no documents', async () => {
    const { port } = portOf(() => Promise.resolve(courseOffers()))
    render(<Harness port={port} tab="documents" />)
    expect(await screen.findByText('Документов в каталоге нет')).toBeTruthy()
  })

  it('shows the data at once on reopen without a request', async () => {
    const { port, load } = portOf(() => Promise.resolve(programOffers()))
    render(<Harness port={port} />)
    await screen.findByText('11 кл., 4 г')
    await userEvent.keyboard('{Escape}')
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })
    await userEvent.click(screen.getByRole('button', { name: 'Открыть' }))
    expect(screen.getByText('11 кл., 4 г')).toBeTruthy()
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('closes on Escape and returns the focus to the opener', async () => {
    const { port } = portOf(() => Promise.resolve(programOffers()))
    render(<Harness port={port} startOpen={false} />)
    const opener = screen.getByRole('button', { name: 'Открыть' })
    await userEvent.click(opener)
    await screen.findByText('11 кл., 4 г')
    await userEvent.keyboard('{Escape}')
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })
    await waitFor(() => {
      expect(document.activeElement).toBe(opener)
    })
  })

  it('keeps the focus inside the dialog', async () => {
    const { port } = portOf(() => Promise.resolve(programOffers()))
    render(<Harness port={port} />)
    await screen.findByText('11 кл., 4 г')
    await userEvent.tab()
    await userEvent.tab()
    await userEvent.tab()
    expect(screen.getByRole('dialog').contains(document.activeElement)).toBe(true)
  })

  it('closes with the close button', async () => {
    const { port } = portOf(() => Promise.resolve(programOffers()))
    render(<Harness port={port} />)
    await userEvent.click(screen.getByRole('button', { name: 'Закрыть' }))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('is a bottom sheet in the mobile mode', () => {
    const { port } = portOf(() => Promise.resolve(programOffers()))
    render(<Harness port={port} mode="mobile" />)
    expect(screen.getByRole('dialog').getAttribute('data-side')).toBe('bottom')
    expect(screen.getByTestId('sheet-grabber')).toBeTruthy()
  })

  it.each(['desktop', 'tablet', null] as const)('is a dialog for the mode %s', (mode) => {
    const { port } = portOf(() => Promise.resolve(programOffers()))
    render(<Harness port={port} mode={mode} />)
    expect(screen.getByRole('dialog').getAttribute('data-side')).toBeNull()
  })
})
