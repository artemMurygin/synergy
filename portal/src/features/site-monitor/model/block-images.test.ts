import { describe, expect, it } from 'vitest'
import { blockImages } from './block-images'

describe('blockImages', () => {
  it('maps null and a bare count', () => {
    expect(blockImages(null)).toBeNull()
    expect(blockImages(4)).toEqual({ total: 4 })
    expect(blockImages(0)).toEqual({ total: 0 })
  })

  it('maps lists to counts and names, removed and added separately', () => {
    expect(
      blockImages({
        removed: [{ src: '/a/b.png', alt: 'Пристав' }],
        added: [
          { src: 'https://x.ru/u/%D0%A0%D0%B8.webp?x=1#h', alt: '   ' },
          { src: '/c.png', alt: ' Риелтор ' }
        ]
      })
    ).toEqual({
      removed: { count: 1, names: ['Пристав'] },
      added: { count: 2, names: ['Ри.webp', 'Риелтор'] }
    })
  })

  it('keeps the file name as is when decoding fails', () => {
    expect(blockImages({ removed: [{ src: '/a/100%.png', alt: '' }], added: [] })).toEqual({
      removed: { count: 1, names: ['100%.png'] },
      added: { count: 0, names: [] }
    })
  })

  it('gives a numeric side a count and no names', () => {
    expect(blockImages({ removed: 3, added: [{ src: '/q.png', alt: '' }] })).toEqual({
      removed: { count: 3, names: [] },
      added: { count: 1, names: ['q.png'] }
    })
  })
})
