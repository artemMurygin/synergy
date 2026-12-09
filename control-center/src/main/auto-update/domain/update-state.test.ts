import { describe, expect, it } from 'vitest'
import { createDownloadProgress } from './update-state'

describe('createDownloadProgress', () => {
  it('округляет процент', () => {
    expect(createDownloadProgress({ percent: 33.6, transferred: 1, total: 3 }).percent).toBe(34)
  })
  it('ограничивает диапазоном 0..100', () => {
    expect(createDownloadProgress({ percent: -5, transferred: 0, total: 1 }).percent).toBe(0)
    expect(createDownloadProgress({ percent: 140, transferred: 1, total: 1 }).percent).toBe(100)
  })
})
