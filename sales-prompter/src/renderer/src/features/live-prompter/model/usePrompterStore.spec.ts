import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_PROMPTER_CONFIG,
  type LatencyMetric,
  type PrompterConfig,
  type PrompterEvent
} from '@shared/contracts'
import { useConfigStore } from '../../prompter-config/model/useConfigStore'
import { usePrompterStore } from './usePrompterStore'

describe('useConfigStore', () => {
  beforeEach(() => {
    useConfigStore.getState().reset()
  })

  it('loads and saves PrompterConfig via IPC bridge and supports live VAD tuning', async () => {
    const customConfig: PrompterConfig = {
      ...DEFAULT_PROMPTER_CONFIG,
      openRouterModel: 'anthropic/claude-3.5-sonnet',
      vadConfig: { ...DEFAULT_PROMPTER_CONFIG.vadConfig, redemptionMs: 500 }
    }

    const api = {
      config: {
        load: vi.fn(async () => customConfig),
        save: vi.fn(async (cfg: PrompterConfig) => cfg)
      },
      prompter: {
        updateConfig: vi.fn()
      }
    }

    await useConfigStore.getState().loadConfig(api)
    expect(useConfigStore.getState().isLoaded).toBe(true)
    expect(useConfigStore.getState().config.openRouterModel).toBe('anthropic/claude-3.5-sonnet')

    useConfigStore.getState().updateVadConfig({ redemptionMs: 400, positiveSpeechThreshold: 0.7 }, api)
    expect(useConfigStore.getState().config.vadConfig.redemptionMs).toBe(400)
    expect(useConfigStore.getState().config.vadConfig.positiveSpeechThreshold).toBe(0.7)
    expect(api.prompter.updateConfig).toHaveBeenCalledTimes(1)

    await useConfigStore.getState().saveConfig(api)
    expect(api.config.save).toHaveBeenCalledWith(useConfigStore.getState().config)
  })
})

describe('usePrompterStore', () => {
  beforeEach(() => {
    usePrompterStore.getState().reset()
  })

  it('subscribes to PrompterBackend events, streams suggestion deltas, and accumulates LatencyMetric[]', () => {
    let listener: ((event: PrompterEvent) => void) | null = null
    const unsubscribeMock = vi.fn()

    const api = {
      start: vi.fn(async () => {}),
      stop: vi.fn(async () => {}),
      onEvent: vi.fn((cb: (event: PrompterEvent) => void) => {
        listener = cb
        return unsubscribeMock
      })
    }

    const unsub = usePrompterStore.getState().subscribe(api)
    expect(api.onEvent).toHaveBeenCalledTimes(1)
    expect(listener).not.toBeNull()

    // Transcript partial -> final + ordering by startedAtMs
    listener!({
      type: 'transcript',
      turnId: 'turn-2',
      speaker: 'client',
      text: 'Дорого',
      isFinal: false,
      startedAtMs: 2000
    })
    listener!({
      type: 'transcript',
      turnId: 'turn-1',
      speaker: 'manager',
      text: 'Здравствуйте!',
      isFinal: true,
      startedAtMs: 500
    })
    listener!({
      type: 'transcript',
      turnId: 'turn-2',
      speaker: 'client',
      text: 'Дороговато для нас сейчас',
      isFinal: true,
      startedAtMs: 2000
    })

    const turns = usePrompterStore.getState().turns
    expect(turns.map((t) => t.turnId)).toEqual(['turn-1', 'turn-2'])
    expect(turns[1].text).toBe('Дороговато для нас сейчас')
    expect(turns[1].isFinal).toBe(true)

    // Suggestion streaming
    listener!({ type: 'suggestion_delta', turnId: 'turn-2', delta: 'Уточните, ' })
    expect(usePrompterStore.getState().isStreamingSuggestion).toBe(true)
    expect(usePrompterStore.getState().suggestionText).toBe('Уточните, ')

    listener!({ type: 'suggestion_delta', turnId: 'turn-2', delta: 'с чем сравнивает.' })
    expect(usePrompterStore.getState().suggestionText).toBe('Уточните, с чем сравнивает.')

    listener!({
      type: 'suggestion_done',
      turnId: 'turn-2',
      fullText: 'Уточните, с чем сравнивает клиент.'
    })
    expect(usePrompterStore.getState().isStreamingSuggestion).toBe(false)
    expect(usePrompterStore.getState().suggestionText).toBe('Уточните, с чем сравнивает клиент.')

    // Stage update
    listener!({ type: 'stage_updated', stage: 'Отработка возражений', reason: 'Цена' })
    expect(usePrompterStore.getState().currentStage).toBe('Отработка возражений')
    expect(usePrompterStore.getState().stageReason).toBe('Цена')

    // Latency metrics accumulation
    const metric: LatencyMetric = {
      turnId: 'turn-2',
      t0SilenceStartMs: 2500,
      t1VadEndMs: 2900,
      t2SttFinalMs: 3150,
      t3LlmFirstTokenMs: 3450,
      t4LlmDoneMs: 3900
    }
    listener!({ type: 'latency_metric', metric })
    expect(usePrompterStore.getState().metrics).toEqual([metric])

    // Error event
    listener!({
      type: 'error',
      code: 'OPENROUTER_RATE_LIMIT',
      message: 'Rate limit exceeded',
      recoverable: true
    })
    expect(usePrompterStore.getState().lastError?.code).toBe('OPENROUTER_RATE_LIMIT')
    expect(usePrompterStore.getState().status).not.toBe('error')

    unsub()
    expect(unsubscribeMock).toHaveBeenCalledTimes(1)
  })

  it('does not leave optimistic running status when api.start rejects and resets streaming on LLM_STREAM_ERROR', async () => {
    let resolveStart!: () => void
    let rejectStart!: (err: Error) => void

    const failingApi = {
      start: vi.fn(
        () =>
          new Promise<void>((_res, rej) => {
            rejectStart = rej
          })
      ),
      stop: vi.fn(async () => {}),
      onEvent: vi.fn(() => () => {})
    }

    const startPromise = usePrompterStore.getState().startSession(DEFAULT_PROMPTER_CONFIG, failingApi)
    // While start is pending, status must NOT be optimistically set to running
    expect(usePrompterStore.getState().status).toBe('idle')

    rejectStart(new Error('gRPC auth failed'))
    await expect(startPromise).rejects.toThrow('gRPC auth failed')

    expect(usePrompterStore.getState().status).toBe('error')
    expect(usePrompterStore.getState().lastError).toMatchObject({
      code: 'SESSION_START_ERROR',
      message: 'gRPC auth failed',
      recoverable: false
    })

    // Concurrent stopSession while startSession is in flight cancels transition to running
    const slowApi = {
      start: vi.fn(
        () =>
          new Promise<void>((res) => {
            resolveStart = res
          })
      ),
      stop: vi.fn(async () => {}),
      onEvent: vi.fn(() => () => {})
    }

    const pendingStart = usePrompterStore.getState().startSession(DEFAULT_PROMPTER_CONFIG, slowApi)
    await usePrompterStore.getState().stopSession(slowApi)
    resolveStart()
    await pendingStart

    expect(usePrompterStore.getState().status).toBe('idle')
    expect(slowApi.stop).toHaveBeenCalledTimes(2)

    // Mid-stream LLM_STREAM_ERROR must clear isStreamingSuggestion
    usePrompterStore.getState().handleEvent({
      type: 'suggestion_delta',
      turnId: 't1',
      delta: 'Начало'
    })
    expect(usePrompterStore.getState().isStreamingSuggestion).toBe(true)

    usePrompterStore.getState().handleEvent({
      type: 'error',
      code: 'LLM_STREAM_ERROR',
      message: 'OpenRouter error (502): Provider failed',
      recoverable: true
    })
    expect(usePrompterStore.getState().isStreamingSuggestion).toBe(false)
    expect(usePrompterStore.getState().lastError?.code).toBe('LLM_STREAM_ERROR')
  })
})
