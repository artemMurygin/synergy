import type { PrompterConfig, SpeakerChannel } from '../../shared/contracts'

export interface DialogTurn {
  speaker: SpeakerChannel
  text: string
  startedAtMs: number
  isFinal?: boolean
}

export interface StreamSuggestionParams {
  config: PrompterConfig
  turns: DialogTurn[]
  currentStage?: string
  signal?: AbortSignal
}

export interface DetectStageParams {
  config: PrompterConfig
  turns: DialogTurn[]
  signal?: AbortSignal
}

export interface OpenRouterClientOptions {
  baseUrl?: string
  fetchImpl?: typeof fetch
  referer?: string
  appTitle?: string
}

interface ChatMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
}

interface OpenRouterErrorPayload {
  message?: string
  code?: number | string
}

interface OpenRouterChoiceDelta {
  delta?: { content?: string }
  message?: { content?: string }
  finish_reason?: string | null
}

interface OpenRouterResponsePayload {
  choices?: OpenRouterChoiceDelta[]
  error?: OpenRouterErrorPayload
  message?: string
}

const DEFAULT_BASE_URL = 'https://openrouter.ai/api/v1/chat/completions'
const DEFAULT_REFERER = 'https://synergy.ru'
const DEFAULT_TITLE = 'Sales Prompter'

function formatOpenRouterErrorPayload(error: OpenRouterErrorPayload): string {
  const codePart = error.code !== undefined ? ` (${error.code})` : ''
  const msg = error.message?.trim() || 'Unknown OpenRouter error'
  return `OpenRouter error${codePart}: ${msg}`
}

function parseSseDataPayload(
  payload: string,
  sseEventType: string
): { done: boolean; token?: string } {
  if (!payload) {
    return { done: false }
  }
  if (payload === '[DONE]') {
    return { done: true }
  }

  let parsed: OpenRouterResponsePayload
  try {
    parsed = JSON.parse(payload) as OpenRouterResponsePayload
  } catch (err) {
    if (sseEventType === 'error') {
      throw new Error(`OpenRouter SSE error: ${payload}`)
    }
    throw new Error(
      `Invalid JSON in OpenRouter SSE stream: ${err instanceof Error ? err.message : String(err)}`
    )
  }

  if (parsed.error) {
    throw new Error(formatOpenRouterErrorPayload(parsed.error))
  }
  if (sseEventType === 'error') {
    throw new Error(parsed.message?.trim() || `OpenRouter SSE error: ${payload}`)
  }

  const choice = parsed.choices?.[0]
  if (choice?.finish_reason === 'error') {
    throw new Error('OpenRouter SSE stream terminated with finish_reason=error')
  }

  const token = choice?.delta?.content
  if (typeof token === 'string' && token.length > 0) {
    return { done: false, token }
  }

  return { done: false }
}

function buildSystemPrompt(config: PrompterConfig, currentStage?: string): string {
  const parts: string[] = [config.systemPrompt.trim()]

  if (currentStage) {
    parts.push(`Текущий этап воронки продаж: ${currentStage}`)
  }

  if (config.objections.length > 0) {
    const objectionsText = config.objections
      .map((item) => `- Если клиент говорит «${item.trigger}»: ${item.response}`)
      .join('\n')
    parts.push(`База отработки возражений:\n${objectionsText}`)
  }

  return parts.filter(Boolean).join('\n\n')
}

function buildDialogTranscript(turns: DialogTurn[]): string {
  const sorted = [...turns].sort((a, b) => a.startedAtMs - b.startedAtMs)
  return sorted
    .map((turn) => {
      const label = turn.speaker === 'client' ? 'Клиент' : 'Менеджер'
      return `${label}: ${turn.text}`
    })
    .join('\n')
}

function normalizeStageAnswer(rawAnswer: string, config: PrompterConfig): string {
  const cleaned = rawAnswer
    .trim()
    .replace(/^["'«»`]+|["'«»`]+$/g, '')
    .trim()
  if (!cleaned) return ''

  const lower = cleaned.toLowerCase()
  const matched = config.funnelStages.find(
    (stage) => stage.name.toLowerCase() === lower || stage.id.toLowerCase() === lower
  )
  if (matched) return matched.name

  const partialMatch = config.funnelStages.find((stage) =>
    lower.includes(stage.name.toLowerCase())
  )
  return partialMatch ? partialMatch.name : cleaned
}

/**
 * HTTPS SSE client for OpenRouter (`chat/completions`).
 * Provides reactive token streaming for sales suggestions and background funnel stage classification.
 */
export class OpenRouterClient {
  private readonly baseUrl: string
  private readonly fetchImpl: typeof fetch
  private readonly referer: string
  private readonly appTitle: string

  constructor(options: OpenRouterClientOptions = {}) {
    this.baseUrl = options.baseUrl ?? DEFAULT_BASE_URL
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch
    this.referer = options.referer ?? DEFAULT_REFERER
    this.appTitle = options.appTitle ?? DEFAULT_TITLE
  }

  /** Streams suggestion tokens via Server-Sent Events with AbortController support. */
  async *streamSuggestion(params: StreamSuggestionParams): AsyncIterable<string> {
    const { config, turns, currentStage, signal } = params
    const transcript = buildDialogTranscript(turns)
    const messages: ChatMessage[] = [
      { role: 'system', content: buildSystemPrompt(config, currentStage) },
      {
        role: 'user',
        content: `История диалога:\n${transcript}\n\nДай короткую подсказку менеджеру для ответа клиенту:`
      }
    ]

    const response = await this.postChatCompletions({
      apiKey: config.openRouterApiKey,
      model: config.openRouterModel,
      messages,
      stream: true,
      signal
    })

    if (!response.body) {
      throw new Error('OpenRouter response body is empty')
    }

    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    let currentSseEvent = ''

    const processLines = function* (lines: string[]): Generator<string, boolean, void> {
      for (const line of lines) {
        const trimmed = line.trim()
        if (!trimmed) {
          currentSseEvent = ''
          continue
        }
        if (trimmed.startsWith(':')) {
          continue
        }
        if (trimmed.startsWith('event:')) {
          currentSseEvent = trimmed.slice('event:'.length).trim()
          continue
        }
        if (!trimmed.startsWith('data:')) {
          continue
        }

        const payload = trimmed.slice('data:'.length).trim()
        const result = parseSseDataPayload(payload, currentSseEvent)
        if (result.done) {
          return true
        }
        if (result.token) {
          yield result.token
        }
      }
      return false
    }

    try {
      while (true) {
        if (signal?.aborted) {
          throw new DOMException('Aborted', 'AbortError')
        }

        const { done, value } = await reader.read()
        if (done) break

        buffer += decoder.decode(value, { stream: true })
        const lines = buffer.split(/\r?\n/)
        buffer = lines.pop() ?? ''

        const streamEnded = yield* processLines(lines)
        if (streamEnded) return
      }

      buffer += decoder.decode()
      if (buffer.trim()) {
        yield* processLines(buffer.split(/\r?\n/))
      }
    } finally {
      reader.cancel().catch(() => {})
    }
  }

  /** Classifies the current sales funnel stage in the background without streaming. */
  async detectStage(params: DetectStageParams): Promise<string> {
    const { config, turns, signal } = params
    if (config.funnelStages.length === 0 || turns.length === 0) {
      return ''
    }

    const stagesList = config.funnelStages
      .map((s) => (s.description ? `- ${s.name} (${s.description})` : `- ${s.name}`))
      .join('\n')

    const messages: ChatMessage[] = [
      {
        role: 'system',
        content:
          'Ты — классификатор этапов воронки продаж. Верни ТОЛЬКО точное название одного текущего этапа из списка без пояснений.'
      },
      {
        role: 'user',
        content: `Возможные этапы:\n${stagesList}\n\nДиалог:\n${buildDialogTranscript(turns)}`
      }
    ]

    const response = await this.postChatCompletions({
      apiKey: config.openRouterApiKey,
      model: config.openRouterModel,
      messages,
      stream: false,
      signal
    })

    const data = (await response.json()) as OpenRouterResponsePayload
    if (data.error) {
      throw new Error(formatOpenRouterErrorPayload(data.error))
    }
    const rawStage = data.choices?.[0]?.message?.content ?? ''
    return normalizeStageAnswer(rawStage, config)
  }

  private async postChatCompletions(params: {
    apiKey: string
    model: string
    messages: ChatMessage[]
    stream: boolean
    signal?: AbortSignal
  }): Promise<Response> {
    if (!params.apiKey.trim()) {
      throw new Error('OpenRouter API key is required')
    }
    const response = await this.fetchImpl(this.baseUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${params.apiKey}`,
        'Content-Type': 'application/json',
        'HTTP-Referer': this.referer,
        'X-Title': this.appTitle
      },
      body: JSON.stringify({
        model: params.model,
        messages: params.messages,
        stream: params.stream
      }),
      signal: params.signal
    })

    if (!response.ok) {
      const errorText = await response.text().catch(() => '')
      throw new Error(`OpenRouter HTTP ${response.status}: ${errorText || response.statusText}`)
    }

    return response
  }
}
