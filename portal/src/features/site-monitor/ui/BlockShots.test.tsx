import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BlockShot } from '../model/site-monitor.schema'
import { BlockShots } from './BlockShots'

const fresh = {
  ensureFresh: vi.fn((shot: BlockShot) => Promise.resolve(shot)),
  refresh: vi.fn(() => Promise.resolve(true)),
  markLoaded: vi.fn()
}
vi.mock('../model/use-fresh-shot', () => ({ useFreshShot: () => fresh }))

const FUTURE = '2026-11-26T13:00:00.000Z'
const NEW_SHOT = { url: '/site-monitor/shots/token-new', expiresAt: FUTURE }

beforeEach(() => {
  vi.stubEnv('VITE_API_URL', 'http://api.test')
  fresh.ensureFresh.mockClear()
  fresh.refresh.mockClear()
})
afterEach(() => {
  cleanup()
  vi.unstubAllEnvs()
})

const renderShots = (shots: { old: BlockShot; new: BlockShot }) =>
  render(<BlockShots date="2026-11-26" cardId="card-1" blockKey="changed:0" shots={shots} />)

describe('BlockShots', () => {
  it('shows both sides with images by VITE_API_URL + url', () => {
    renderShots({ old: { url: '/site-monitor/shots/token-old', expiresAt: FUTURE }, new: NEW_SHOT })
    const images = screen.getAllByRole('img')
    expect(images.map((i) => i.getAttribute('src'))).toEqual([
      'http://api.test/site-monitor/shots/token-old',
      'http://api.test/site-monitor/shots/token-new'
    ])
    expect(screen.getByText('Было')).toBeTruthy()
    expect(screen.getByText('Стало')).toBeTruthy()
  })

  it('hides a null side', () => {
    renderShots({ old: null, new: NEW_SHOT })
    expect(screen.queryByText('Было')).toBeNull()
    expect(screen.getAllByRole('img')).toHaveLength(1)
  })

  it('shows the reason text for an unavailable shot', () => {
    renderShots({ old: { unavailable: 'expired' }, new: NEW_SHOT })
    expect(screen.getByText('удалён по сроку хранения (90 дней)')).toBeTruthy()
  })

  it('on a phone stacks the shots and makes an unavailable shot a compact 96 px plaque', () => {
    renderShots({ old: { unavailable: 'expired' }, new: NEW_SHOT })
    const reason = screen.getByText('удалён по сроку хранения (90 дней)')
    expect(reason.parentElement?.className).toContain('max-sm:min-h-24')
    expect(reason.closest('figure')?.parentElement?.className).toMatch(/flex-col[^"]*sm:flex-row/)
  })

  it('opens the full size in a dialog after ensuring the link is fresh', async () => {
    renderShots({ old: null, new: NEW_SHOT })
    fireEvent.click(screen.getByRole('button', { name: /Стало/ }))
    await waitFor(() => expect(screen.getByRole('dialog')).toBeTruthy())
    expect(fresh.ensureFresh).toHaveBeenCalledWith(NEW_SHOT, { blockKey: 'changed:0', side: 'new' })
    expect(screen.getAllByRole('img')).toHaveLength(2)
  })

  it('reloads the card when an image fails to load', () => {
    renderShots({ old: null, new: NEW_SHOT })
    fireEvent.error(screen.getByRole('img'))
    expect(fresh.refresh).toHaveBeenCalledTimes(1)
  })

  it('marks the shot as loaded on load', () => {
    renderShots({ old: null, new: NEW_SHOT })
    fireEvent.load(screen.getByRole('img'))
    expect(fresh.markLoaded).toHaveBeenCalled()
  })
})
