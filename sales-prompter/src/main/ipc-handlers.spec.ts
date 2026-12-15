import { describe, expect, it, vi } from 'vitest'
import type { PrompterEvent } from '../shared/contracts'
import { handlePushAudioPayload } from './ipc-handlers'
import type { PrompterBackend } from './prompter/backend-port'

function createMockBackend(overrides: Partial<PrompterBackend> = {}): PrompterBackend {
  return {
    start: vi.fn(async () => {}),
    stop: vi.fn(async () => {}),
    pushAudioChunk: vi.fn(),
    updateConfig: vi.fn(),
    onEvent: vi.fn(() => () => {}),
    ...overrides
  }
}

describe('handlePushAudioPayload', () => {
  it('forwards valid audio payload including t0Ms and t1Ms to backend', () => {
    const backend = createMockBackend()
    const emitError = vi.fn<(event: PrompterEvent) => void>()
    const logError = vi.fn()
    const pcm16 = new Uint8Array([1, 2, 3, 4])

    handlePushAudioPayload(
      {
        channel: 'client',
        pcm16,
        vadEvent: 'speech_end',
        t0Ms: 1200,
        t1Ms: 1600
      },
      backend,
      emitError,
      logError
    )

    expect(backend.pushAudioChunk).toHaveBeenCalledWith(
      'client',
      pcm16,
      'speech_end',
      1200,
      1600
    )
    expect(emitError).not.toHaveBeenCalled()
    expect(logError).not.toHaveBeenCalled()
  })

  it('catches malformed payloads without throwing and emits recoverable error event', () => {
    const backend = createMockBackend()
    const emitError = vi.fn<(event: PrompterEvent) => void>()
    const logError = vi.fn()

    expect(() =>
      handlePushAudioPayload({ channel: 'invalid_channel', pcm16: new Uint8Array(0) }, backend, emitError, logError)
    ).not.toThrow()
    expect(() =>
      handlePushAudioPayload(null, backend, emitError, logError)
    ).not.toThrow()
    expect(() =>
      handlePushAudioPayload(
        { channel: 'client', pcm16: 'not-bytes', t0Ms: -5 },
        backend,
        emitError,
        logError
      )
    ).not.toThrow()

    expect(backend.pushAudioChunk).not.toHaveBeenCalled()
    expect(emitError).toHaveBeenCalledTimes(3)
    expect(logError).toHaveBeenCalledTimes(3)
    for (const [event] of emitError.mock.calls) {
      expect(event).toMatchObject({
        type: 'error',
        code: 'IPC_PUSH_AUDIO_ERROR',
        recoverable: true
      })
    }
  })

  it('catches synchronous backend.pushAudioChunk errors and reports error event', () => {
    const backend = createMockBackend({
      pushAudioChunk: vi.fn(() => {
        throw new Error('gRPC write failed')
      })
    })
    const emitError = vi.fn<(event: PrompterEvent) => void>()
    const logError = vi.fn()

    expect(() =>
      handlePushAudioPayload(
        { channel: 'manager', pcm16: new Uint8Array([1, 2]) },
        backend,
        emitError,
        logError
      )
    ).not.toThrow()

    expect(logError).toHaveBeenCalledTimes(1)
    expect(emitError).toHaveBeenCalledWith({
      type: 'error',
      code: 'IPC_PUSH_AUDIO_ERROR',
      message: 'gRPC write failed',
      recoverable: true
    })
  })
})
