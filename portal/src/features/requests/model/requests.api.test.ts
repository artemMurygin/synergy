import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { authorizedUpload, useSessionStore } from '@/features/auth'
import { json, page, requestFixture, stubFetch } from '@/test/helpers'
import {
  deleteFile,
  deleteRequestAttachment,
  getRequest,
  listMyRequests,
  requestAttachmentLink,
  submitRequest,
  uploadFile
} from './requests.api'

vi.mock('@/features/auth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/auth')>()),
  authorizedUpload: vi.fn()
}))

const body = {
  title: 'Сверка актов',
  currentProcess: 'Сверяю',
  desiredOutcome: 'Само',
  dataSources: '1С',
  companyBenefit: 'Выгода',
  priorUsage: { used: true, details: 'Макросы' },
  attachmentFileIds: ['f1'],
  frequency: { count: 5, period: 'week' as const },
  minutesPerRun: 20,
  peopleCount: 3
}

beforeEach(() => {
  useSessionStore.setState(useSessionStore.getInitialState())
  useSessionStore.getState().signIn('tok', { id: 'u1', login: 'ivan', mustChangePassword: false, roles: [], fullName: 'ivan', lastName: null, firstName: null, middleName: null, position: null, department: null })
})
afterEach(() => vi.unstubAllGlobals())

describe('requests.api', () => {
  it('submitRequest posts the body to /portal/requests and parses the created request', async () => {
    const { calls } = stubFetch(() => json(requestFixture, 201))
    const created = await submitRequest(body)
    expect(calls[0]).toMatchObject({ method: 'POST', path: '/portal/requests', body })
    expect(created.id).toBe(requestFixture.id)
  })

  it('listMyRequests asks /portal/requests/my with the page', async () => {
    const { calls } = stubFetch(() => json(page([requestFixture], 2)))
    const result = await listMyRequests(2)
    expect(calls[0]).toMatchObject({ method: 'GET', path: '/portal/requests/my' })
    expect(new URLSearchParams(calls[0]?.search).get('page')).toBe('2')
    expect(result.items).toHaveLength(1)
  })

  it('getRequest asks /portal/requests/:id', async () => {
    const { calls } = stubFetch(() => json(requestFixture))
    await getRequest(requestFixture.id)
    expect(calls[0]).toMatchObject({ method: 'GET', path: `/portal/requests/${requestFixture.id}` })
  })

  it('rejects an answer of an unexpected shape', async () => {
    stubFetch(() => json({ nope: true }))
    await expect(getRequest(requestFixture.id)).rejects.toMatchObject({ kind: 'unexpected' })
  })

  it('uploadFile sends the file through authorizedUpload with progress and signal', async () => {
    const stored = { id: 'f1', name: 'a.png', mediaType: 'image/png', kind: 'image', sizeBytes: 3 }
    const spy = vi.mocked(authorizedUpload).mockResolvedValue(stored)
    const onProgress = vi.fn()
    const signal = new AbortController().signal
    const file = new File(['abc'], 'a.png', { type: 'image/png' })
    await expect(uploadFile(file, { onProgress, signal })).resolves.toEqual(stored)
    const [path, form, options] = spy.mock.calls[0]!
    expect(path).toBe('/files')
    expect((form as FormData).get('file')).toBeInstanceOf(File)
    expect(options.onProgress).toBe(onProgress)
    expect(options.signal).toBe(signal)
    expect(options.schema.safeParse(stored).success).toBe(true)
  })

  it('deleteFile calls DELETE /files/:id', async () => {
    const { calls } = stubFetch(() => new Response(null, { status: 204 }))
    await deleteFile('f1')
    expect(calls[0]).toMatchObject({ method: 'DELETE', path: '/files/f1' })
  })

  it('requestAttachmentLink posts to the download-link path and makes the url absolute', async () => {
    const { calls } = stubFetch(() => json({ url: '/files/f1/content?token=abc', expiresAt: '2026-11-06T10:05:00.000Z' }))
    const link = await requestAttachmentLink('r1', 'f1')
    expect(calls[0]).toMatchObject({ method: 'POST', path: '/portal/requests/r1/attachments/f1/download-link' })
    expect(link.url).toMatch(/^https?:\/\/.+\/files\/f1\/content\?token=abc$/)
    expect(link.expiresAt).toBe('2026-11-06T10:05:00.000Z')
  })

  it('deleteRequestAttachment calls DELETE /portal/requests/:id/attachments/:fileId', async () => {
    const { calls } = stubFetch(() => new Response(null, { status: 204 }))
    await deleteRequestAttachment('r1', 'f1')
    expect(calls[0]).toMatchObject({ method: 'DELETE', path: '/portal/requests/r1/attachments/f1' })
  })
})
