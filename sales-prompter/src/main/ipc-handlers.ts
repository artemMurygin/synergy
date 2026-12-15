import { z } from 'zod'
import {
  SpeakerChannelSchema,
  VadEventSchema,
  type PrompterEvent,
  type SpeakerChannel,
  type VadEvent
} from '../shared/contracts'
import type { PrompterBackend } from './prompter/backend-port'

export interface PushAudioIpcPayload {
  channel: SpeakerChannel
  pcm16: Uint8Array
  vadEvent?: VadEvent
  t0Ms?: number
  t1Ms?: number
}

const OptionalTimestampSchema = z.number().finite().nonnegative().optional()

function normalizePcm16(raw: unknown): Uint8Array {
  if (raw === undefined || raw === null) {
    return new Uint8Array(0)
  }
  if (raw instanceof Uint8Array) {
    return raw
  }
  if (raw instanceof ArrayBuffer) {
    return new Uint8Array(raw)
  }
  if (ArrayBuffer.isView(raw)) {
    return new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength)
  }
  if (Array.isArray(raw)) {
    return new Uint8Array(raw)
  }
  throw new TypeError('Invalid pcm16 audio payload')
}

/**
 * Validates and dispatches an incoming `prompter:push-audio` IPC payload without letting
 * malformed payloads or backend exceptions crash the Electron Main process.
 */
export function handlePushAudioPayload(
  rawPayload: unknown,
  backend: PrompterBackend,
  emitError: (event: PrompterEvent) => void,
  logError: (message: string, err: unknown) => void = (msg, err) => console.error(msg, err)
): void {
  try {
    if (!rawPayload || typeof rawPayload !== 'object') {
      throw new TypeError('Invalid PUSH_AUDIO payload: expected object')
    }
    const payload = rawPayload as Record<string, unknown>
    const channel = SpeakerChannelSchema.parse(payload.channel)
    const vadEvent =
      payload.vadEvent !== undefined ? VadEventSchema.parse(payload.vadEvent) : undefined
    const t0Ms = OptionalTimestampSchema.parse(payload.t0Ms)
    const t1Ms = OptionalTimestampSchema.parse(payload.t1Ms)
    const pcm16 = normalizePcm16(payload.pcm16)

    backend.pushAudioChunk(channel, pcm16, vadEvent, t0Ms, t1Ms)
  } catch (err) {
    logError('[main] Failed to handle PUSH_AUDIO IPC payload:', err)
    emitError({
      type: 'error',
      code: 'IPC_PUSH_AUDIO_ERROR',
      message: err instanceof Error ? err.message : String(err),
      recoverable: true
    })
  }
}
