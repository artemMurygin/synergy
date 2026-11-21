import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@/lib/errors'
import { createTestClient, queryWrapper } from '@/test/helpers'
import { MY_REQUESTS_KEY, requestQuery } from './requests.queries'
import { useDeleteRequestAttachment } from './use-delete-request-attachment'
import { useDownloadAttachment } from './use-download-attachment'

const api = vi.hoisted(() => ({ requestAttachmentLink: vi.fn(), deleteRequestAttachment: vi.fn() }))
vi.mock('./requests.api', async (importOriginal) => ({ ...(await importOriginal<object>()), ...api }))

const REQUEST_ID = '11111111-1111-4111-8111-111111111111'

function deferred<T = void>() {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

beforeEach(() => vi.resetAllMocks())

describe('useDownloadAttachment', () => {
  it('follows the link with a hidden anchor, pendingFileId only while requesting', async () => {
    const link = deferred<{ url: string; expiresAt: string }>()
    api.requestAttachmentLink.mockReturnValue(link.promise)
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
    const { result } = renderHook(() => useDownloadAttachment(REQUEST_ID), { wrapper: queryWrapper(createTestClient()) })
    let done!: Promise<void>
    act(() => {
      done = result.current.download('f1')
    })
    await waitFor(() => expect(result.current.pendingFileId).toBe('f1'))
    await act(async () => {
      link.resolve({ url: 'https://api.test/files/f1/content?token=t', expiresAt: 'x' })
      await done
    })
    expect(api.requestAttachmentLink).toHaveBeenCalledWith(REQUEST_ID, 'f1')
    expect(click).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(result.current.pendingFileId).toBeNull())
    expect(result.current.error).toBeNull()
    click.mockRestore()
  })

  it('reports 410 as a deleted file of that fileId', async () => {
    api.requestAttachmentLink.mockRejectedValue(new ApiError('unexpected', 'gone', 410))
    const { result } = renderHook(() => useDownloadAttachment(REQUEST_ID), { wrapper: queryWrapper(createTestClient()) })
    await act(() => result.current.download('f1', 'a.pdf'))
    await waitFor(() => expect(result.current.error).toMatchObject({ fileId: 'f1', kind: 'deleted' }))
    expect(result.current.pendingFileId).toBeNull()
  })

  it('reports another error as a failure with the file name', async () => {
    api.requestAttachmentLink.mockRejectedValue(new ApiError('unavailable', 'x'))
    const { result } = renderHook(() => useDownloadAttachment(REQUEST_ID), { wrapper: queryWrapper(createTestClient()) })
    await act(() => result.current.download('f1', 'a.pdf'))
    await waitFor(() => expect(result.current.error).toMatchObject({ fileId: 'f1', kind: 'failed', message: 'Не удалось скачать «a.pdf»' }))
  })
})

describe('useDeleteRequestAttachment', () => {
  it('sets pendingFileId during the request and invalidates the request and the list', async () => {
    const request = deferred()
    api.deleteRequestAttachment.mockReturnValue(request.promise)
    const client = createTestClient()
    const invalidate = vi.spyOn(client, 'invalidateQueries')
    const { result } = renderHook(() => useDeleteRequestAttachment(REQUEST_ID), { wrapper: queryWrapper(client) })
    let done!: Promise<boolean>
    act(() => {
      done = result.current.remove('f1', 'a.pdf')
    })
    await waitFor(() => expect(result.current.pendingFileId).toBe('f1'))
    await act(async () => {
      request.resolve()
      expect(await done).toBe(true)
    })
    expect(api.deleteRequestAttachment).toHaveBeenCalledWith(REQUEST_ID, 'f1')
    expect(invalidate).toHaveBeenCalledWith({ queryKey: requestQuery(REQUEST_ID).queryKey })
    expect(invalidate).toHaveBeenCalledWith({ queryKey: MY_REQUESTS_KEY })
    await waitFor(() => expect(result.current.pendingFileId).toBeNull())
    expect(result.current.error).toBeNull()
  })

  it('on failure keeps the cache, resets pending and names the file', async () => {
    api.deleteRequestAttachment.mockRejectedValue(new ApiError('unavailable', 'x'))
    const client = createTestClient()
    const invalidate = vi.spyOn(client, 'invalidateQueries')
    const { result } = renderHook(() => useDeleteRequestAttachment(REQUEST_ID), { wrapper: queryWrapper(client) })
    await act(async () => {
      expect(await result.current.remove('f1', 'a.pdf')).toBe(false)
    })
    await waitFor(() => expect(result.current.error?.title).toContain('a.pdf'))
    expect(invalidate).not.toHaveBeenCalled()
    expect(result.current.pendingFileId).toBeNull()
  })
})
