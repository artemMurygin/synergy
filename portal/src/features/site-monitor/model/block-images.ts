import type { ChangeBlock } from './site-monitor.schema'

export interface ImageSide {
  count: number
  names: string[]
}

export type BlockImages = { total: number } | { removed: ImageSide; added: ImageSide }

type ImagesValue = ChangeBlock['images']
type Side = Exclude<ImagesValue, number | null>['removed']

function fileName(src: string): string {
  const raw = (src.split(/[?#]/)[0] ?? '').split('/').filter(Boolean).pop() ?? ''
  try {
    return decodeURIComponent(raw)
  } catch {
    return raw
  }
}

function imageName(image: { src: string; alt: string }): string {
  const alt = image.alt.trim()
  return alt !== '' ? alt : fileName(image.src)
}

function side(value: Side): ImageSide {
  return typeof value === 'number' ? { count: value, names: [] } : { count: value.length, names: value.map(imageName) }
}

export function blockImages(images: ImagesValue): BlockImages | null {
  if (images === null) return null
  if (typeof images === 'number') return { total: images }
  return { removed: side(images.removed), added: side(images.added) }
}
