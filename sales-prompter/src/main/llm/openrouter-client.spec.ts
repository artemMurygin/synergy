import { describe, expect, it, vi } from 'vitest'
import { DEFAULT_PROMPTER_CONFIG, type PrompterConfig } from '../../shared/contracts'
import { OpenRouterClient, type DialogTurn } from './openrouter-client'

function makeConfig(overrides: Partial<PrompterConfig> = {}): PrompterConfig {
  return {
    ...DEFAULT_PROMPTER_CONFIG,
    openRouterApiKey: 'or-test-key',
    openRouterModel: 'google/gemini-2.5-flash',
    ...overrides
  }
}

function makeSseStream(chunks: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder()
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk))
      }
      controller.close()
    }
  })
}

describe('OpenRouterClient', () => {
  it('streams SSE tokens with system prompt, objections, and chronologically sorted turns', async () => {
    let capturedUrl = ''
    let capturedInit: RequestInit | undefined

    const fetchMock: typeof fetch = vi.fn(async (url, init) => {
      capturedUrl = String(url)
      capturedInit = init
      const sseBody = makeSseStream([
        ': OPENROUTER PROCESSING\n\n',
        'data: {"choices":[{"delta":{"content":"Уточ"}}]}\n',
        '\ndata: {"choices":[{"delta":{"content":"ните"}}]}\n\n',
        'data: {"choices":[{"delta":{"content":" бюджет."}}]}\n\ndata: [DONE]\n\n'
      ])
      return new Response(sseBody, {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' }
      })
    })

    const client = new OpenRouterClient({ fetchImpl: fetchMock })
    const turns: DialogTurn[] = [
      { speaker: 'client', text: 'Это слишком дорого', startedAtMs: 2000 },
      { speaker: 'manager', text: 'Расскажите о вашей задаче', startedAtMs: 1000 }
    ]

    const tokens: string[] = []
    for await (const token of client.streamSuggestion({
      config: makeConfig(),
      turns,
      currentStage: 'Отработка возражений'
    })) {
      tokens.push(token)
    }

    expect(tokens).toEqual(['Уточ', 'ните', ' бюджет.'])
    expect(capturedUrl).toBe('https://openrouter.ai/api/v1/chat/completions')
    expect(capturedInit?.method).toBe('POST')

    const headers = capturedInit?.headers as Record<string, string>
    expect(headers.Authorization).toBe('Bearer or-test-key')

    const body = JSON.parse(String(capturedInit?.body))
    expect(body.model).toBe('google/gemini-2.5-flash')
    expect(body.stream).toBe(true)
    expect(body.messages[0].role).toBe('system')
    expect(body.messages[0].content).toContain('Дорого / нет бюджета')
    expect(body.messages[0].content).toContain('Отработка возражений')
    // Chronological order: 1000ms manager first, 2000ms client second
    const dialogText = body.messages.slice(1).map((m: { content: string }) => m.content).join('\n')
    expect(dialogText.indexOf('Расскажите о вашей задаче')).toBeLessThan(
      dialogText.indexOf('Это слишком дорого')
    )
  })

  it('supports AbortController cancellation during SSE streaming', async () => {
    const controller = new AbortController()
    const encoder = new TextEncoder()

    const fetchMock: typeof fetch = vi.fn(async (_url, init) => {
      const signal = init?.signal
      const stream = new ReadableStream<Uint8Array>({
        start(streamCtrl) {
          streamCtrl.enqueue(
            encoder.encode('data: {"choices":[{"delta":{"content":"Первый"}}]}\n\n')
          )
          signal?.addEventListener('abort', () => {
            streamCtrl.error(new DOMException('Aborted', 'AbortError'))
          })
        }
      })
      return new Response(stream, { status: 200 })
    })

    const client = new OpenRouterClient({ fetchImpl: fetchMock })
    const received: string[] = []

    await expect(async () => {
      for await (const token of client.streamSuggestion({
        config: makeConfig(),
        turns: [{ speaker: 'client', text: 'Привет', startedAtMs: 100 }],
        signal: controller.signal
      })) {
        received.push(token)
        controller.abort()
      }
    }).rejects.toThrow()

    expect(received).toEqual(['Первый'])
  })

  it('throws descriptive error when OpenRouter returns non-OK status', async () => {
    const fetchMock: typeof fetch = vi.fn(
      async () => new Response('Invalid API key', { status: 401 })
    )
    const client = new OpenRouterClient({ fetchImpl: fetchMock })

    await expect(async () => {
      for await (const _ of client.streamSuggestion({
        config: makeConfig(),
        turns: [{ speaker: 'client', text: 'Алло', startedAtMs: 100 }]
      })) {
        // noop
      }
    }).rejects.toThrow(/401/)
  })

  it('detectStage classifies current funnel stage in background and normalizes output', async () => {
    let capturedBody: Record<string, unknown> | undefined
    const fetchMock: typeof fetch = vi.fn(async (_url, init) => {
      capturedBody = JSON.parse(String(init?.body))
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: '  "Отработка возражений"  ' } }]
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    })

    const client = new OpenRouterClient({ fetchImpl: fetchMock })
    const stage = await client.detectStage({
      config: makeConfig(),
      turns: [
        { speaker: 'manager', text: 'Стоимость 50 тысяч рублей', startedAtMs: 100 },
        { speaker: 'client', text: 'Дороговато для нас сейчас', startedAtMs: 200 }
      ]
    })

    expect(stage).toBe('Отработка возражений')
    expect(capturedBody?.stream).toBe(false)
  })

  it('detectStage matches stage by id if model returns stage id', async () => {
    const fetchMock: typeof fetch = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: 'needs' } }]
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    })

    const client = new OpenRouterClient({ fetchImpl: fetchMock })
    const stage = await client.detectStage({
      config: makeConfig(),
      turns: [{ speaker: 'client', text: 'Нам нужна автоматизация отдела', startedAtMs: 100 }]
    })

    expect(stage).toBe('Выявление потребностей')
  })

  it('throws descriptive error when OpenRouter returns an error payload inside HTTP 200 SSE stream', async () => {
    const fetchMock: typeof fetch = vi.fn(async () => {
      const sseBody = makeSseStream([
        'data: {"choices":[{"delta":{"content":"Частичный "}}]}\n\n',
        'data: {"error":{"message":"Provider returned error","code":502}}\n\n'
      ])
      return new Response(sseBody, {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' }
      })
    })

    const client = new OpenRouterClient({ fetchImpl: fetchMock })
    const tokens: string[] = []

    await expect(async () => {
      for await (const token of client.streamSuggestion({
        config: makeConfig(),
        turns: [{ speaker: 'client', text: 'Дорого', startedAtMs: 100 }]
      })) {
        tokens.push(token)
      }
    }).rejects.toThrow(/502.*Provider returned error/)

    expect(tokens).toEqual(['Частичный '])
  })

  it('throws on SSE event: error or finish_reason=error and on HTTP 200 JSON error in detectStage', async () => {
    const fetchSseEventError: typeof fetch = vi.fn(async () => {
      const sseBody = makeSseStream([
        'event: error\ndata: {"message":"Upstream timeout"}\n\n'
      ])
      return new Response(sseBody, { status: 200 })
    })

    const sseClient = new OpenRouterClient({ fetchImpl: fetchSseEventError })
    await expect(async () => {
      for await (const _ of sseClient.streamSuggestion({
        config: makeConfig(),
        turns: [{ speaker: 'client', text: 'Привет', startedAtMs: 100 }]
      })) {
        // noop
      }
    }).rejects.toThrow(/Upstream timeout/)

    const fetchFinishError: typeof fetch = vi.fn(async () => {
      const sseBody = makeSseStream([
        'data: {"choices":[{"delta":{},"finish_reason":"error"}]}\n\n'
      ])
      return new Response(sseBody, { status: 200 })
    })
    const finishErrClient = new OpenRouterClient({ fetchImpl: fetchFinishError })
    await expect(async () => {
      for await (const _ of finishErrClient.streamSuggestion({
        config: makeConfig(),
        turns: [{ speaker: 'client', text: 'Привет', startedAtMs: 100 }]
      })) {
        // noop
      }
    }).rejects.toThrow(/finish_reason=error/)

    const fetchDetectErr: typeof fetch = vi.fn(async () => {
      return new Response(
        JSON.stringify({ error: { message: 'Model overloaded', code: 503 } }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    })
    const detectClient = new OpenRouterClient({ fetchImpl: fetchDetectErr })
    await expect(
      detectClient.detectStage({
        config: makeConfig(),
        turns: [{ speaker: 'client', text: 'Привет', startedAtMs: 100 }]
      })
    ).rejects.toThrow(/503.*Model overloaded/)
  })
})
