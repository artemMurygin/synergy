import { describe, expect, it } from 'vitest'
import { createDownloadProgress, toView, type UpdateState } from './update-state'

describe('createDownloadProgress', () => {
  it('округляет процент', () => {
    expect(createDownloadProgress({ percent: 33.6, transferred: 1, total: 3 }).percent).toBe(34)
  })
  it('ограничивает диапазоном 0..100', () => {
    expect(createDownloadProgress({ percent: -5, transferred: 0, total: 1 }).percent).toBe(0)
    expect(createDownloadProgress({ percent: 140, transferred: 1, total: 1 }).percent).toBe(100)
  })
})

describe('toView', () => {
  const progress = { percent: 34, transferred: 29, total: 85 }
  it('available', () => {
    expect(toView({ status: 'available', version: '2.0.0' }, '1.0.0')).toEqual({
      status: 'available', version: '2.0.0', currentVersion: '1.0.0'
    })
  })
  it('downloading foreground', () => {
    expect(toView({ status: 'downloading', version: '2.0.0', mode: 'foreground', progress }, '1.0.0')).toEqual({
      status: 'downloading', version: '2.0.0', ...progress
    })
  })
  it('downloaded foreground -> ready', () => {
    expect(toView({ status: 'downloaded', version: '2.0.0', mode: 'foreground', restartAt: 123 }, '1.0.0')).toEqual({
      status: 'ready', version: '2.0.0', restartAt: 123
    })
  })
  it('failed', () => {
    expect(toView({ status: 'failed', version: '2.0.0' }, '1.0.0')).toEqual({ status: 'failed', version: '2.0.0' })
  })
  it.each<UpdateState>([
    { status: 'idle' },
    { status: 'checking' },
    { status: 'downloading', version: '2', mode: 'background', progress },
    { status: 'downloaded', version: '2', mode: 'background' },
    { status: 'installing', version: '2' }
  ])('$status ($#) -> idle', (state) => {
    expect(toView(state, '1.0.0')).toEqual({ status: 'idle' })
  })
})
