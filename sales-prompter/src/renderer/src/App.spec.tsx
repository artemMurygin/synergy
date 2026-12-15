// @vitest-environment jsdom
import { StrictMode, act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_PROMPTER_CONFIG, type PrompterEvent } from '@shared/contracts'
import type { PushAudioPayload } from '../../../preload/index'
import { useConfigStore } from './features/prompter-config'
import { usePrompterStore } from './features/live-prompter'

const mockState = vi.hoisted(() => ({
  playerProps: null as null | {
    onFrame?: (frame: {
      client: Float32Array
      manager: Float32Array
      clientPcm16: Uint8Array
      managerPcm16: Uint8Array
      timestampMs: number
      clientLevel: number
      managerLevel: number
    }) => void
    onEnded?: () => void
  },
  vadProps: null as null | {
    onSpeechConfirmed?: (channel: 'client' | 'manager', tStartMs: number) => void
    onSpeechAudio?: (channel: 'client' | 'manager', audio: Float32Array) => void
    onSpeechEnd?: (
      channel: 'client' | 'manager',
      payload: { t0SilenceStartMs: number; t1VadEndMs: number; audio: Float32Array }
    ) => void
  },
  processStereoFrame: vi.fn(async () => {}),
  vadFlush: vi.fn(async () => {}),
  vadReset: vi.fn(),
  playerPlay: vi.fn(async () => {})
}))

vi.mock('./features/audio-player', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./features/audio-player')>()
  return {
    ...actual,
    useStereoPlayer: (opts: NonNullable<typeof mockState.playerProps>) => {
      mockState.playerProps = opts
      return {
        fileName: 'test.wav',
        isPlaying: false,
        isLoading: false,
        durationSec: 10,
        currentTimeSec: 0,
        isMono: false,
        warning: null,
        levels: { client: 0, manager: 0 },
        swapChannels: false,
        loadFile: vi.fn(async () => {}),
        play: mockState.playerPlay,
        pause: vi.fn(),
        seek: vi.fn(),
        stop: vi.fn()
      }
    },
    useDualSileroVad: (opts: NonNullable<typeof mockState.vadProps>) => {
      mockState.vadProps = opts
      return {
        isReady: true,
        error: null,
        processStereoFrame: mockState.processStereoFrame,
        reset: mockState.vadReset,
        flush: mockState.vadFlush
      }
    }
  }
})

import { App } from './App'

describe('App integration: VAD gating and playback-end drain', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    Element.prototype.scrollIntoView = vi.fn()
    useConfigStore.getState().reset()
    usePrompterStore.getState().reset()
    mockState.processStereoFrame.mockClear()
    mockState.vadFlush.mockClear()
    mockState.vadReset.mockClear()
    mockState.playerPlay.mockClear()
  })

  afterEach(() => {
    vi.useRealTimers()
    delete (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT
  })

  it('does not push raw silence frames directly to STT, forwards confirmed speech & t0/t1, and waits for LLM stream after onEnded', async () => {
    const pushedAudio: PushAudioPayload[] = []
    let eventListener: ((event: PrompterEvent) => void) | null = null
    const stopSpy = vi.fn(async () => {})

    ;(window as unknown as { api: unknown }).api = {
      prompter: {
        start: vi.fn(async () => {}),
        stop: stopSpy,
        pushAudio: vi.fn((payload: PushAudioPayload) => {
          pushedAudio.push(payload)
        }),
        updateConfig: vi.fn(async () => {}),
        onEvent: vi.fn((cb: (event: PrompterEvent) => void) => {
          eventListener = cb
          return () => {
            eventListener = null
          }
        })
      },
      config: {
        load: vi.fn(async () => DEFAULT_PROMPTER_CONFIG),
        save: vi.fn(async (cfg: unknown) => cfg)
      },
      window: {
        setMode: vi.fn(async (mode: string) => mode),
        getMode: vi.fn(async () => 'studio'),
        onModeChanged: vi.fn(() => () => {})
      }
    }

    const container = document.createElement('div')
    const root = createRoot(container)

    await act(async () => {
      root.render(
        <StrictMode>
          <App />
        </StrictMode>
      )
    })

    await act(async () => {
      await usePrompterStore.getState().startSession(DEFAULT_PROMPTER_CONFIG)
    })

    // Raw stereo frame goes to VAD only, NOT directly to pushAudio (avoids sending silence / < minSpeechMs bursts)
    act(() => {
      mockState.playerProps!.onFrame!({
        client: new Float32Array(512),
        manager: new Float32Array(512),
        clientPcm16: new Uint8Array([1, 2]),
        managerPcm16: new Uint8Array([3, 4]),
        timestampMs: 0,
        clientLevel: 0,
        managerLevel: 0
      })
    })
    expect(mockState.processStereoFrame).toHaveBeenCalledTimes(1)
    expect(pushedAudio).toHaveLength(0)

    // Confirmed speech and speech_end carry PCM16 and both t0Ms and t1Ms
    act(() => {
      mockState.vadProps!.onSpeechConfirmed!('client', 1000)
      mockState.vadProps!.onSpeechAudio!('client', new Float32Array([0.5, -0.5]))
      mockState.vadProps!.onSpeechEnd!('client', {
        t0SilenceStartMs: 1400,
        t1VadEndMs: 1800,
        audio: new Float32Array(0)
      })
    })

    expect(pushedAudio).toHaveLength(3)
    expect(pushedAudio[0]).toMatchObject({
      channel: 'client',
      vadEvent: 'speech_start',
      t0Ms: 1000
    })
    expect(pushedAudio[1].pcm16.byteLength).toBe(4)
    expect(pushedAudio[2]).toMatchObject({
      channel: 'client',
      vadEvent: 'speech_end',
      t0Ms: 1400,
      t1Ms: 1800
    })

    // Audio playback ends while LLM is streaming -> stopSession must NOT fire immediately
    act(() => {
      eventListener?.({
        type: 'transcript',
        turnId: 'turn-1',
        speaker: 'client',
        text: 'Очень дорого',
        isFinal: true,
        startedAtMs: 1000
      })
      eventListener?.({
        type: 'suggestion_delta',
        turnId: 'turn-1',
        delta: 'Уточните бюджет'
      })
    })

    await act(async () => {
      mockState.playerProps!.onEnded!()
      await Promise.resolve()
    })

    expect(mockState.vadFlush).toHaveBeenCalledTimes(1)
    expect(stopSpy).not.toHaveBeenCalled()

    await act(async () => {
      vi.advanceTimersByTime(3000)
    })
    expect(stopSpy).not.toHaveBeenCalled()

    // LLM completes -> stopSession fires after short post-suggestion settle
    act(() => {
      eventListener?.({
        type: 'suggestion_done',
        turnId: 'turn-1',
        fullText: 'Уточните бюджет клиента'
      })
    })

    await act(async () => {
      await vi.advanceTimersByTimeAsync(350)
    })
    expect(stopSpy).toHaveBeenCalledTimes(1)

    act(() => {
      root.unmount()
    })
  })
})
