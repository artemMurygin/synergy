import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_PROMPTER_CONFIG } from '@shared/contracts'
import {
  PlaybackEndDrainController,
  extractPlaybackDrainSnapshot
} from './playbackDrain'
import { usePrompterStore } from './usePrompterStore'

describe('PlaybackEndDrainController', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    usePrompterStore.getState().reset()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('waits after playback end until active STT partial and LLM suggestion stream finish', async () => {
    const api = {
      start: vi.fn(async () => {}),
      stop: vi.fn(async () => {}),
      onEvent: vi.fn(() => () => {})
    }
    await usePrompterStore.getState().startSession(DEFAULT_PROMPTER_CONFIG, api)

    // Client is mid-utterance (non-final partial) when playback ends
    usePrompterStore.getState().handleEvent({
      type: 'transcript',
      turnId: 'turn-last',
      speaker: 'client',
      text: 'Слишком',
      isFinal: false,
      startedAtMs: 1000
    })

    const flushVad = vi.fn(async () => {})
    const drain = new PlaybackEndDrainController({
      flushVad,
      getSnapshot: () => extractPlaybackDrainSnapshot(usePrompterStore.getState()),
      subscribeSnapshot: (listener) => usePrompterStore.subscribe(listener),
      stopSession: () => usePrompterStore.getState().stopSession(api),
      settleDelayMs: 1500,
      postSuggestionDelayMs: 300,
      maxDrainWaitMs: 15000
    })

    await drain.onPlaybackEnded()
    expect(flushVad).toHaveBeenCalledTimes(1)
    expect(drain.isPlaybackEnded()).toBe(true)
    expect(api.stop).not.toHaveBeenCalled()

    // Even after 2000ms, STT partial is still pending -> must NOT stop yet
    vi.advanceTimersByTime(2000)
    expect(api.stop).not.toHaveBeenCalled()

    // STT final arrives at +2000ms
    usePrompterStore.getState().handleEvent({
      type: 'transcript',
      turnId: 'turn-last',
      speaker: 'client',
      text: 'Слишком дорого для нас',
      isFinal: true,
      startedAtMs: 1000
    })

    // Within settleDelayMs (1500ms), LLM starts streaming at +400ms -> still must NOT stop
    vi.advanceTimersByTime(400)
    expect(api.stop).not.toHaveBeenCalled()

    usePrompterStore.getState().handleEvent({
      type: 'suggestion_delta',
      turnId: 'turn-last',
      delta: 'Уточните '
    })

    // While LLM is streaming for 3000ms, session stays open
    vi.advanceTimersByTime(3000)
    expect(api.stop).not.toHaveBeenCalled()

    // LLM finishes and metric arrives
    usePrompterStore.getState().handleEvent({
      type: 'suggestion_done',
      turnId: 'turn-last',
      fullText: 'Уточните бюджет клиента.'
    })
    usePrompterStore.getState().handleEvent({
      type: 'latency_metric',
      metric: {
        turnId: 'turn-last',
        t0SilenceStartMs: 1200,
        t1VadEndMs: 1600,
        t2SttFinalMs: 1850,
        t3LlmFirstTokenMs: 2250,
        t4LlmDoneMs: 5250
      }
    })

    // Stops cleanly after postSuggestionDelayMs (300ms)
    vi.advanceTimersByTime(299)
    expect(api.stop).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(1)
    expect(api.stop).toHaveBeenCalledTimes(1)
    expect(usePrompterStore.getState().status).toBe('idle')
    expect(drain.isPlaybackEnded()).toBe(false)
  })

  it('cancels pending stopSession when user restarts playback during drain buffer', async () => {
    const api = {
      start: vi.fn(async () => {}),
      stop: vi.fn(async () => {}),
      onEvent: vi.fn(() => () => {})
    }
    await usePrompterStore.getState().startSession(DEFAULT_PROMPTER_CONFIG, api)

    const drain = new PlaybackEndDrainController({
      flushVad: vi.fn(async () => {}),
      getSnapshot: () => extractPlaybackDrainSnapshot(usePrompterStore.getState()),
      subscribeSnapshot: (listener) => usePrompterStore.subscribe(listener),
      stopSession: () => usePrompterStore.getState().stopSession(api),
      settleDelayMs: 1500
    })

    await drain.onPlaybackEnded()
    expect(drain.isPlaybackEnded()).toBe(true)

    vi.advanceTimersByTime(500)
    drain.cancel()
    expect(drain.isPlaybackEnded()).toBe(false)

    await vi.advanceTimersByTimeAsync(5000)
    expect(api.stop).not.toHaveBeenCalled()
    expect(usePrompterStore.getState().status).toBe('running')
  })

  it('enforces maxDrainWaitMs timeout if backend hangs indefinitely', async () => {
    const api = {
      start: vi.fn(async () => {}),
      stop: vi.fn(async () => {}),
      onEvent: vi.fn(() => () => {})
    }
    await usePrompterStore.getState().startSession(DEFAULT_PROMPTER_CONFIG, api)

    usePrompterStore.getState().handleEvent({
      type: 'suggestion_delta',
      turnId: 'turn-hang',
      delta: 'Повисло...'
    })

    const drain = new PlaybackEndDrainController({
      flushVad: vi.fn(async () => {}),
      getSnapshot: () => extractPlaybackDrainSnapshot(usePrompterStore.getState()),
      subscribeSnapshot: (listener) => usePrompterStore.subscribe(listener),
      stopSession: () => usePrompterStore.getState().stopSession(api),
      maxDrainWaitMs: 5000
    })

    await drain.onPlaybackEnded()
    vi.advanceTimersByTime(4999)
    expect(api.stop).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(1)
    expect(api.stop).toHaveBeenCalledTimes(1)
    expect(usePrompterStore.getState().status).toBe('idle')
  })
})
