import { describe, expect, it } from 'vitest'
import { ApiError, apiErrorFrom, toApiError, unavailableError } from './errors'

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

describe('toApiError', () => {
  it.each([
    [400, 'bad_request'],
    [401, 'unauthorized'],
    [403, 'forbidden'],
    [404, 'not_found'],
    [409, 'conflict']
  ] as const)('maps HTTP %i to kind %s', async (status, kind) => {
    const error = await toApiError(json(status, { message: 'm' }))
    expect(error).toBeInstanceOf(ApiError)
    expect(error.kind).toBe(kind)
    expect(error.status).toBe(status)
  })

  it('keeps the server message and code', async () => {
    const error = await toApiError(json(409, { message: 'Заявка уже решена', code: 'REQUEST_ALREADY_DECIDED' }))
    expect(error.message).toBe('Заявка уже решена')
    expect(error.code).toBe('REQUEST_ALREADY_DECIDED')
  })

  it('falls back to a status line when the body is not JSON', async () => {
    const error = await toApiError(new Response('boom', { status: 400 }))
    expect(error.kind).toBe('bad_request')
    expect(error.message).toBe('Сервер ответил ошибкой 400')
    expect(error.code).toBeNull()
  })

  it('treats other statuses as unexpected', async () => {
    expect((await toApiError(json(500, {}))).kind).toBe('unexpected')
    expect((await toApiError(json(422, {}))).kind).toBe('unexpected')
  })

  it('joins message arrays of a validation error', async () => {
    const error = await toApiError(json(400, { message: ['a', 'b'] }))
    expect(error.message).toBe('a; b')
  })
})

describe('unavailableError', () => {
  it('is distinct from every HTTP error and has no status', () => {
    const error = unavailableError()
    expect(error.kind).toBe('unavailable')
    expect(error.status).toBeNull()
    expect(error).toBeInstanceOf(ApiError)
  })
})

describe('apiErrorFrom', () => {
  it('reads kind, message and code from a JSON body', () => {
    const error = apiErrorFrom(409, JSON.stringify({ message: 'занято', code: 'PORTAL_ATTACHMENT_IN_USE' }))
    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ kind: 'conflict', status: 409, message: 'занято', code: 'PORTAL_ATTACHMENT_IN_USE' })
  })

  it('reads the fileId of a file error', () => {
    const error = apiErrorFrom(409, JSON.stringify({ message: 'занято', code: 'PORTAL_ATTACHMENT_IN_USE', fileId: 'f-1' }))
    expect(error.fileId).toBe('f-1')
  })

  it('has a null fileId when the body has none', () => {
    expect(apiErrorFrom(409, JSON.stringify({ message: 'занято' })).fileId).toBeNull()
    expect(apiErrorFrom(404, '').fileId).toBeNull()
  })

  it('joins an array of messages', () => {
    expect(apiErrorFrom(400, JSON.stringify({ message: ['a', 'b'] })).message).toBe('a; b')
  })

  it('falls back to the status line without a body', () => {
    const error = apiErrorFrom(404, '')
    expect(error).toMatchObject({ kind: 'not_found', message: 'Сервер ответил ошибкой 404', code: null })
  })

  it('falls back to the status line for a non-JSON body', () => {
    const error = apiErrorFrom(400, 'boom')
    expect(error).toMatchObject({ kind: 'bad_request', message: 'Сервер ответил ошибкой 400' })
  })

  it('keeps 413 and 415 distinguishable by status', () => {
    const tooBig = apiErrorFrom(413, '{}')
    const unsupported = apiErrorFrom(415, '{}')
    expect(tooBig.status).toBe(413)
    expect(unsupported.status).toBe(415)
    expect(tooBig.kind).toBe('unexpected')
  })
})

describe('toApiError Retry-After', () => {
  const with429 = (headers: Record<string, string>) =>
    new Response(JSON.stringify({ message: 'slow' }), { status: 429, headers })

  it('reads whole seconds from Retry-After', async () => {
    expect((await toApiError(with429({ 'Retry-After': '270' }))).retryAfterSeconds).toBe(270)
  })

  it('is null without the header', async () => {
    expect((await toApiError(with429({}))).retryAfterSeconds).toBeNull()
  })

  it.each(['soon', '-5', '1.5', ''])('is null for garbage %j', async (value) => {
    expect((await toApiError(with429({ 'Retry-After': value }))).retryAfterSeconds).toBeNull()
  })
})
