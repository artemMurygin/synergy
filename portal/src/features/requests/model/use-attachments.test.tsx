import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@/lib/errors'
import { useAttachments } from './use-attachments'

const api = vi.hoisted(() => ({ uploadFile: vi.fn(), deleteFile: vi.fn() }))
vi.mock('./requests.api', () => api)

const createObjectURL = vi.fn()
const revokeObjectURL = vi.fn()
let counter = 0

beforeEach(() => {
  vi.resetAllMocks()
  counter = 0
  createObjectURL.mockImplementation(() => `blob:preview-${String(++counter)}`)
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL, revokeObjectURL }))
  api.deleteFile.mockResolvedValue(undefined)
})

const file = (name: string, size = 1000) => ({ name, size }) as File

interface Pending {
  resolve: (id: string) => void
  reject: (error: unknown) => void
  onProgress?: (fraction: number) => void
  signal?: AbortSignal
}

function pendingUploads(): Pending[] {
  const list: Pending[] = []
  api.uploadFile.mockImplementation(
    (_file: File, options: { onProgress?: (f: number) => void; signal?: AbortSignal } = {}) =>
      new Promise((resolve, reject) => {
        options.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
        list.push({
          resolve: (id) => resolve({ id }),
          reject,
          onProgress: options.onProgress,
          signal: options.signal
        })
      })
  )
  return list
}

describe('useAttachments', () => {
  it('shows an image at once, reports progress and marks it uploaded', async () => {
    const uploads = pendingUploads()
    const { result } = renderHook(() => useAttachments())
    act(() => result.current.add([file('a.png', 2048)]))
    expect(result.current.items).toHaveLength(1)
    expect(result.current.items[0]).toMatchObject({
      name: 'a.png',
      sizeBytes: 2048,
      kind: 'image',
      progress: 0,
      state: 'uploading',
      previewUrl: 'blob:preview-1'
    })
    expect(result.current.isUploading).toBe(true)

    act(() => uploads[0]?.onProgress?.(0.45))
    expect(result.current.items[0]?.progress).toBe(0.45)

    await act(async () => uploads[0]?.resolve('file-1'))
    expect(result.current.items[0]).toMatchObject({ state: 'uploaded', fileId: 'file-1', progress: 1 })
    expect(result.current.isUploading).toBe(false)
    expect(result.current.uploadedFileIds).toEqual(['file-1'])
  })

  it('gives a document no thumbnail', () => {
    pendingUploads()
    const { result } = renderHook(() => useAttachments())
    act(() => result.current.add([file('a.pdf')]))
    expect(result.current.items[0]?.kind).toBe('document')
    expect(result.current.items[0]?.previewUrl).toBeNull()
    expect(createObjectURL).not.toHaveBeenCalled()
  })

  it('collects rejected files from the precheck and does not upload them', () => {
    pendingUploads()
    const { result } = renderHook(() => useAttachments())
    act(() => result.current.add([file('a.svg')]))
    expect(result.current.items).toEqual([])
    expect(result.current.rejected).toHaveLength(1)
    expect(api.uploadFile).not.toHaveBeenCalled()
  })

  it('cancels an upload in progress and revokes the preview', () => {
    const uploads = pendingUploads()
    const { result } = renderHook(() => useAttachments())
    act(() => result.current.add([file('a.png')]))
    const localId = result.current.items[0]?.localId ?? ''
    act(() => result.current.remove(localId))
    expect(uploads[0]?.signal?.aborted).toBe(true)
    expect(result.current.items).toEqual([])
    expect(api.deleteFile).not.toHaveBeenCalled()
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:preview-1')
  })

  it('deletes an uploaded file, ignoring a failure of the deletion', async () => {
    const uploads = pendingUploads()
    api.deleteFile.mockRejectedValue(new ApiError('unavailable', 'x'))
    const { result } = renderHook(() => useAttachments())
    act(() => result.current.add([file('a.pdf')]))
    await act(async () => uploads[0]?.resolve('file-1'))
    act(() => result.current.remove(result.current.items[0]?.localId ?? ''))
    expect(api.deleteFile).toHaveBeenCalledWith('file-1')
    expect(result.current.items).toEqual([])
  })

  it('shows 415 and 413 texts in the row', async () => {
    const uploads = pendingUploads()
    const { result } = renderHook(() => useAttachments())
    act(() => result.current.add([file('a.pdf'), file('b.png')]))
    await act(async () => uploads[0]?.reject(new ApiError('unexpected', 'x', 415)))
    await act(async () => uploads[1]?.reject(new ApiError('unexpected', 'x', 413)))
    expect(result.current.items[0]?.state).toBe('error')
    expect(result.current.items[0]?.error).toMatch(/содержимое не похоже на PDF/)
    expect(result.current.items[1]?.error).toBe('Больше 20 МБ. Уменьшите изображение и загрузите заново')
    expect(result.current.isUploading).toBe(false)
  })

  it('uploadedFileIds skips failed rows and keeps the order of choice', async () => {
    const uploads = pendingUploads()
    const { result } = renderHook(() => useAttachments())
    act(() => result.current.add([file('a.pdf'), file('b.pdf'), file('c.pdf')]))
    await act(async () => uploads[2]?.resolve('c'))
    await act(async () => uploads[1]?.reject(new ApiError('unexpected', 'x', 415)))
    await act(async () => uploads[0]?.resolve('a'))
    expect(result.current.uploadedFileIds).toEqual(['a', 'c'])
  })

  it('markUnavailable turns the row into an error', async () => {
    const uploads = pendingUploads()
    const { result } = renderHook(() => useAttachments())
    act(() => result.current.add([file('a.pdf')]))
    await act(async () => uploads[0]?.resolve('file-1'))
    act(() => result.current.markUnavailable('file-1', 'Файл больше недоступен'))
    expect(result.current.items[0]).toMatchObject({ state: 'error', error: 'Файл больше недоступен' })
    expect(result.current.uploadedFileIds).toEqual([])
  })

  it('reset clears everything and revokes previews', async () => {
    pendingUploads()
    const { result } = renderHook(() => useAttachments())
    act(() => result.current.add([file('a.png'), file('b.jpg')]))
    act(() => result.current.reset())
    expect(result.current.items).toEqual([])
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:preview-1')
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:preview-2')
  })

  it('revokes previews on unmount', () => {
    pendingUploads()
    const { result, unmount } = renderHook(() => useAttachments())
    act(() => result.current.add([file('a.png')]))
    unmount()
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:preview-1')
  })

  it('counts rows already in the list against the limit of 10', async () => {
    pendingUploads()
    const { result } = renderHook(() => useAttachments())
    act(() => result.current.add(Array.from({ length: 10 }, (_, i) => file(`f${String(i)}.pdf`))))
    act(() => result.current.add([file('extra.pdf')]))
    await waitFor(() => expect(result.current.items).toHaveLength(10))
    expect(result.current.rejected).toHaveLength(1)
  })
})
