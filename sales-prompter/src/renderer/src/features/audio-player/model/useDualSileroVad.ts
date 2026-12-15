import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Message,
  NonRealTimeVAD,
  type FrameProcessorOptions
} from '@ricky0123/vad-web'
import type { FrameProcessorInterface } from '@ricky0123/vad-web/dist/frame-processor'
import {
  DEFAULT_VAD_CONFIG,
  type SpeakerChannel,
  type VadConfig
} from '@shared/contracts'

export const VAD_SAMPLE_RATE = 16000
export const DEFAULT_VAD_FRAME_SAMPLES = 1536
export const DEFAULT_VAD_CONFIG_DEBOUNCE_MS = 150

export interface VadSpeechEndPayload {
  t0SilenceStartMs: number
  t1VadEndMs: number
  audio: Float32Array
}

export interface VadProcessor extends FrameProcessorInterface {
  pause?: () => unknown
  reset?: () => void
  dispose?: () => void | Promise<void>
}

export type CreateVadProcessorFn = (
  channel: SpeakerChannel,
  options: FrameProcessorOptions
) => VadProcessor | Promise<VadProcessor>

export interface DualSileroVadOptions {
  vadConfig?: VadConfig
  frameSamples?: number
  createProcessor?: CreateVadProcessorFn
  onSpeechStart?: (channel: SpeakerChannel, tStartMs: number) => void
  onSpeechConfirmed?: (channel: SpeakerChannel, tStartMs: number) => void
  onSpeechAudio?: (channel: SpeakerChannel, audio: Float32Array) => void
  onSpeechEnd?: (channel: SpeakerChannel, payload: VadSpeechEndPayload) => void
  onVadMisfire?: (channel: SpeakerChannel) => void
}

interface ChannelState {
  processor: VadProcessor | null
  buffer: Float32Array
  speaking: boolean
  silenceStartMs: number | null
  speechStartMs: number | null
  preSpeechRing: Float32Array[]
  pendingSpeechChunks: Float32Array[]
  speechFrameCount: number
  speechConfirmed: boolean
}

/** Converts a duration in milliseconds to a positive Silero VAD frame count at 16 kHz. */
export function msToVadFrames(ms: number, frameSamples: number = DEFAULT_VAD_FRAME_SAMPLES): number {
  const frameDurationMs = (frameSamples / VAD_SAMPLE_RATE) * 1000
  return Math.max(1, Math.round(ms / frameDurationMs))
}

/** Builds @ricky0123/vad-web FrameProcessorOptions from VadConfig. */
export function buildFrameProcessorOptions(
  vadConfig: VadConfig,
  frameSamples: number = DEFAULT_VAD_FRAME_SAMPLES
): FrameProcessorOptions {
  return {
    positiveSpeechThreshold: vadConfig.positiveSpeechThreshold,
    negativeSpeechThreshold: vadConfig.negativeSpeechThreshold,
    redemptionFrames: msToVadFrames(vadConfig.redemptionMs, frameSamples),
    minSpeechFrames: msToVadFrames(vadConfig.minSpeechMs, frameSamples),
    preSpeechPadFrames: msToVadFrames(vadConfig.preSpeechPadMs, frameSamples),
    frameSamples,
    submitUserSpeechOnPause: true
  }
}

function resolveVadAssetsBaseUrl(): string {
  if (typeof window !== 'undefined' && window.location?.href) {
    return new URL('vad-assets/', window.location.href).href
  }
  return '/vad-assets/'
}

const modelBufferCache = new Map<string, Promise<ArrayBuffer>>()

async function fetchVadModelUncached(path: string): Promise<ArrayBuffer> {
  if (path.startsWith('file:')) {
    return await new Promise<ArrayBuffer>((resolve, reject) => {
      const xhr = new XMLHttpRequest()
      xhr.open('GET', path, true)
      xhr.responseType = 'arraybuffer'
      xhr.onload = () => {
        if (xhr.status === 200 || xhr.status === 0) {
          resolve(xhr.response as ArrayBuffer)
        } else {
          reject(new Error(`Failed to fetch VAD model (${xhr.status}): ${path}`))
        }
      }
      xhr.onerror = () => reject(new Error(`Failed to fetch VAD model: ${path}`))
      xhr.send()
    })
  }
  const response = await fetch(path)
  if (!response.ok) {
    throw new Error(`Failed to fetch VAD model (${response.status}): ${path}`)
  }
  return await response.arrayBuffer()
}

async function fetchVadModel(path: string): Promise<ArrayBuffer> {
  let pending = modelBufferCache.get(path)
  if (!pending) {
    pending = fetchVadModelUncached(path).catch((err) => {
      modelBufferCache.delete(path)
      throw err
    })
    modelBufferCache.set(path, pending)
  }
  const buffer = await pending
  return buffer.slice(0)
}

async function defaultCreateProcessor(
  _channel: SpeakerChannel,
  options: FrameProcessorOptions
): Promise<VadProcessor> {
  const baseUrl = resolveVadAssetsBaseUrl()
  const vad = await NonRealTimeVAD.new({
    ...options,
    modelURL: `${baseUrl}silero_vad_legacy.onnx`,
    modelFetcher: fetchVadModel,
    ortConfig: (ort) => {
      ort.env.wasm.wasmPaths = baseUrl
      ort.env.wasm.numThreads = 1
    }
  })
  if (!vad.frameProcessor) {
    throw new Error('Silero VAD frameProcessor failed to initialize')
  }
  return vad.frameProcessor
}

function concatFloat32(a: Float32Array, b: Float32Array): Float32Array {
  if (a.length === 0) return b
  if (b.length === 0) return a
  const merged = new Float32Array(a.length + b.length)
  merged.set(a, 0)
  merged.set(b, a.length)
  return merged
}

function createEmptyChannelState(): ChannelState {
  return {
    processor: null,
    buffer: new Float32Array(0),
    speaking: false,
    silenceStartMs: null,
    speechStartMs: null,
    preSpeechRing: [],
    pendingSpeechChunks: [],
    speechFrameCount: 0,
    speechConfirmed: false
  }
}

async function disposeProcessor(processor: VadProcessor | null): Promise<void> {
  if (!processor) return
  try {
    processor.pause?.()
  } catch {
    // Ignore pause cleanup error
  }
  try {
    processor.reset?.()
  } catch {
    // Ignore reset cleanup error
  }
  try {
    await processor.dispose?.()
  } catch {
    // Ignore dispose cleanup error
  }
}

/**
 * Runs two independent Silero VAD instances (client & manager) over 16 kHz Float32 frames,
 * filters silence and short bursts < minSpeechMs, and tracks T0 (silence start) and T1 (VAD end).
 */
export class DualSileroVadController {
  private vadConfig: VadConfig
  private readonly frameSamples: number
  private readonly createProcessor: CreateVadProcessorFn
  private readonly onSpeechStart?: (channel: SpeakerChannel, tStartMs: number) => void
  private readonly onSpeechConfirmed?: (channel: SpeakerChannel, tStartMs: number) => void
  private readonly onSpeechAudio?: (channel: SpeakerChannel, audio: Float32Array) => void
  private readonly onSpeechEnd?: (channel: SpeakerChannel, payload: VadSpeechEndPayload) => void
  private readonly onVadMisfire?: (channel: SpeakerChannel) => void

  private initialized = false
  private disposed = false
  private configEpoch = 0
  private activeInitEpoch = 0
  private activeInitPromise: Promise<void> | null = null

  private channelQueues: Record<SpeakerChannel, Promise<void>> = {
    client: Promise.resolve(),
    manager: Promise.resolve()
  }
  private channels: Record<SpeakerChannel, ChannelState> = {
    client: createEmptyChannelState(),
    manager: createEmptyChannelState()
  }

  constructor(options: DualSileroVadOptions = {}) {
    this.vadConfig = options.vadConfig ? { ...options.vadConfig } : { ...DEFAULT_VAD_CONFIG }
    this.frameSamples = options.frameSamples ?? DEFAULT_VAD_FRAME_SAMPLES
    this.createProcessor = options.createProcessor ?? defaultCreateProcessor
    this.onSpeechStart = options.onSpeechStart
    this.onSpeechConfirmed = options.onSpeechConfirmed
    this.onSpeechAudio = options.onSpeechAudio
    this.onSpeechEnd = options.onSpeechEnd
    this.onVadMisfire = options.onVadMisfire
  }

  async init(): Promise<void> {
    if (this.disposed) return
    if (this.initialized && this.activeInitEpoch === this.configEpoch) return
    if (this.activeInitPromise && this.activeInitEpoch === this.configEpoch) {
      return this.activeInitPromise
    }

    const previousInit = this.activeInitPromise
    const targetEpoch = this.configEpoch
    const configSnapshot = { ...this.vadConfig }

    const run = async (): Promise<void> => {
      if (previousInit) {
        await previousInit.catch(() => {})
      }

      if (this.disposed || targetEpoch !== this.configEpoch) {
        return
      }

      await this.recreateProcessors(configSnapshot, targetEpoch)
    }

    const promise = run().finally(() => {
      if (this.activeInitPromise === promise) {
        this.activeInitPromise = null
      }
    })

    this.activeInitEpoch = targetEpoch
    this.activeInitPromise = promise
    return promise
  }

  private async recreateProcessors(configSnapshot: VadConfig, targetEpoch: number): Promise<void> {
    const opts = buildFrameProcessorOptions(configSnapshot, this.frameSamples)
    const [clientRes, managerRes] = await Promise.allSettled([
      Promise.resolve(this.createProcessor('client', opts)),
      Promise.resolve(this.createProcessor('manager', opts))
    ])

    const clientProc = clientRes.status === 'fulfilled' ? clientRes.value : null
    const managerProc = managerRes.status === 'fulfilled' ? managerRes.value : null

    if (clientRes.status === 'rejected' || managerRes.status === 'rejected') {
      await Promise.all([disposeProcessor(clientProc), disposeProcessor(managerProc)])
      const firstErr =
        clientRes.status === 'rejected'
          ? clientRes.reason
          : (managerRes as PromiseRejectedResult).reason
      throw firstErr
    }

    if (this.disposed || targetEpoch !== this.configEpoch) {
      await Promise.all([disposeProcessor(clientProc), disposeProcessor(managerProc)])
      return
    }

    const oldClient = this.channels.client.processor
    const oldManager = this.channels.manager.processor

    clientProc!.resume()
    managerProc!.resume()

    this.channels.client = {
      ...createEmptyChannelState(),
      processor: clientProc
    }
    this.channels.manager = {
      ...createEmptyChannelState(),
      processor: managerProc
    }
    this.initialized = true

    await Promise.all([disposeProcessor(oldClient), disposeProcessor(oldManager)])
  }

  isInitialized(): boolean {
    return this.initialized
  }

  async updateConfig(nextConfig: VadConfig): Promise<void> {
    this.vadConfig = { ...nextConfig }
    this.configEpoch += 1
    this.initialized = false
    if (this.disposed) return
    await this.init()
  }

  reset(): void {
    for (const key of ['client', 'manager'] as const) {
      const ch = this.channels[key]
      ch.buffer = new Float32Array(0)
      this.clearChannelSpeechState(ch)
      ch.preSpeechRing = []
      ch.processor?.endSegment()
    }
  }

  async flush(timestampMs: number = Date.now()): Promise<void> {
    if (this.disposed) return
    await Promise.all([
      this.flushChannel('client', timestampMs),
      this.flushChannel('manager', timestampMs)
    ])
  }

  async dispose(): Promise<void> {
    this.disposed = true
    this.initialized = false
    this.configEpoch += 1

    if (this.activeInitPromise) {
      await this.activeInitPromise.catch(() => {})
    }

    const clientProc = this.channels.client.processor
    const managerProc = this.channels.manager.processor
    this.channels.client = createEmptyChannelState()
    this.channels.manager = createEmptyChannelState()

    await Promise.all([disposeProcessor(clientProc), disposeProcessor(managerProc)])
  }

  async processStereoFrame(
    clientSamples: Float32Array,
    managerSamples: Float32Array,
    timestampMs: number
  ): Promise<void> {
    if (this.disposed) return
    await Promise.all([
      this.processChannelFrame('client', clientSamples, timestampMs),
      this.processChannelFrame('manager', managerSamples, timestampMs)
    ])
  }

  processChannelFrame(
    channel: SpeakerChannel,
    samples: Float32Array,
    timestampMs: number
  ): Promise<void> {
    const run = async (): Promise<void> => {
      if (this.disposed) return
      if (!this.initialized || this.activeInitPromise) {
        await this.init()
      }
      if (this.disposed) return

      const ch = this.channels[channel]
      if (!ch.processor) return

      ch.buffer = concatFloat32(ch.buffer, samples)
      const frameDurationMs = (this.frameSamples / VAD_SAMPLE_RATE) * 1000
      let offset = 0
      let chunkIndex = 0

      while (ch.buffer.length - offset >= this.frameSamples) {
        const chunk = ch.buffer.slice(offset, offset + this.frameSamples)
        const chunkTimestampMs = timestampMs + chunkIndex * frameDurationMs
        await this.runSingleChunk(channel, ch, chunk, chunkTimestampMs)
        offset += this.frameSamples
        chunkIndex++
      }

      ch.buffer = offset > 0 ? ch.buffer.slice(offset) : ch.buffer
    }

    const next = this.channelQueues[channel].then(run, run)
    this.channelQueues[channel] = next
    return next
  }

  private async flushChannel(channel: SpeakerChannel, timestampMs: number): Promise<void> {
    const run = async (): Promise<void> => {
      if (this.disposed) return
      const ch = this.channels[channel]
      if (!ch.processor) {
        ch.buffer = new Float32Array(0)
        this.clearChannelSpeechState(ch)
        ch.preSpeechRing = []
        return
      }

      if (ch.speaking && ch.buffer.length > 0 && ch.buffer.length < this.frameSamples) {
        const padded = new Float32Array(this.frameSamples)
        padded.set(ch.buffer, 0)
        ch.buffer = new Float32Array(0)
        await this.runSingleChunk(channel, ch, padded, timestampMs)
      } else {
        ch.buffer = new Float32Array(0)
      }

      if (ch.speaking && ch.processor) {
        const endResult = ch.processor.endSegment()
        const wasConfirmed = ch.speechConfirmed
        const pendingChunks = ch.pendingSpeechChunks
        const speechStartMs = ch.speechStartMs
        const t1VadEndMs = timestampMs
        const t0SilenceStartMs = ch.silenceStartMs ?? t1VadEndMs

        this.clearChannelSpeechState(ch)
        ch.preSpeechRing = []

        if (endResult.msg === Message.SpeechEnd && endResult.audio) {
          if (!wasConfirmed && pendingChunks.length > 0) {
            this.onSpeechConfirmed?.(channel, speechStartMs ?? t0SilenceStartMs)
            for (const pendingChunk of pendingChunks) {
              this.onSpeechAudio?.(channel, pendingChunk)
            }
          }
          this.onSpeechEnd?.(channel, {
            t0SilenceStartMs,
            t1VadEndMs,
            audio: endResult.audio
          })
        } else if (endResult.msg === Message.VADMisfire) {
          this.onVadMisfire?.(channel)
        }
      } else {
        this.clearChannelSpeechState(ch)
        ch.preSpeechRing = []
      }
    }

    const next = this.channelQueues[channel].then(run, run)
    this.channelQueues[channel] = next
    return next
  }

  private clearChannelSpeechState(ch: ChannelState): void {
    ch.speaking = false
    ch.silenceStartMs = null
    ch.speechStartMs = null
    ch.speechFrameCount = 0
    ch.speechConfirmed = false
    ch.pendingSpeechChunks = []
  }

  private async runSingleChunk(
    channel: SpeakerChannel,
    ch: ChannelState,
    chunk: Float32Array,
    chunkTimestampMs: number
  ): Promise<void> {
    if (!ch.processor || this.disposed) return
    const opts = buildFrameProcessorOptions(this.vadConfig, this.frameSamples)
    const result = await ch.processor.process(chunk)

    if (result.msg === Message.SpeechStart) {
      ch.speaking = true
      ch.silenceStartMs = null
      ch.speechStartMs = chunkTimestampMs
      ch.speechFrameCount = 1
      ch.speechConfirmed = false
      ch.pendingSpeechChunks = [...ch.preSpeechRing, chunk]
      ch.preSpeechRing = []

      this.onSpeechStart?.(channel, chunkTimestampMs)

      if (ch.speechFrameCount >= opts.minSpeechFrames) {
        ch.speechConfirmed = true
        this.onSpeechConfirmed?.(channel, ch.speechStartMs)
        for (const pendingChunk of ch.pendingSpeechChunks) {
          this.onSpeechAudio?.(channel, pendingChunk)
        }
        ch.pendingSpeechChunks = []
      }
    } else if (ch.speaking) {
      if (result.probs && result.probs.isSpeech >= this.vadConfig.positiveSpeechThreshold) {
        ch.speechFrameCount += 1
      }

      if (!ch.speechConfirmed) {
        if (result.msg !== Message.VADMisfire) {
          ch.pendingSpeechChunks.push(chunk)
          if (ch.speechFrameCount >= opts.minSpeechFrames) {
            ch.speechConfirmed = true
            this.onSpeechConfirmed?.(channel, ch.speechStartMs ?? chunkTimestampMs)
            for (const pendingChunk of ch.pendingSpeechChunks) {
              this.onSpeechAudio?.(channel, pendingChunk)
            }
            ch.pendingSpeechChunks = []
          }
        }
      } else if (result.msg !== Message.SpeechEnd && result.msg !== Message.VADMisfire) {
        this.onSpeechAudio?.(channel, chunk)
      }
    } else {
      ch.preSpeechRing.push(chunk)
      while (ch.preSpeechRing.length > opts.preSpeechPadFrames) {
        ch.preSpeechRing.shift()
      }
    }

    if (ch.speaking && result.probs) {
      if (result.probs.isSpeech < this.vadConfig.negativeSpeechThreshold) {
        if (ch.silenceStartMs === null) {
          ch.silenceStartMs = chunkTimestampMs
        }
      } else if (result.probs.isSpeech >= this.vadConfig.positiveSpeechThreshold) {
        ch.silenceStartMs = null
      }
    }

    if (result.msg === Message.SpeechEnd) {
      const t1VadEndMs = chunkTimestampMs
      const t0SilenceStartMs =
        ch.silenceStartMs ?? Math.max(0, t1VadEndMs - this.vadConfig.redemptionMs)
      const wasConfirmed = ch.speechConfirmed
      const remainingChunks = ch.pendingSpeechChunks
      const speechStartMs = ch.speechStartMs

      this.clearChannelSpeechState(ch)

      if (!wasConfirmed && remainingChunks.length > 0) {
        this.onSpeechConfirmed?.(channel, speechStartMs ?? t0SilenceStartMs)
        for (const pendingChunk of remainingChunks) {
          this.onSpeechAudio?.(channel, pendingChunk)
        }
      } else if (wasConfirmed) {
        this.onSpeechAudio?.(channel, chunk)
      }

      if (result.audio) {
        this.onSpeechEnd?.(channel, {
          t0SilenceStartMs,
          t1VadEndMs,
          audio: result.audio
        })
      }
    } else if (result.msg === Message.VADMisfire) {
      this.clearChannelSpeechState(ch)
      this.onVadMisfire?.(channel)
    }
  }
}

export interface UseDualSileroVadOptions {
  vadConfig: VadConfig
  frameSamples?: number
  configUpdateDebounceMs?: number
  createProcessor?: CreateVadProcessorFn
  onSpeechStart?: (channel: SpeakerChannel, tStartMs: number) => void
  onSpeechConfirmed?: (channel: SpeakerChannel, tStartMs: number) => void
  onSpeechAudio?: (channel: SpeakerChannel, audio: Float32Array) => void
  onSpeechEnd?: (channel: SpeakerChannel, payload: VadSpeechEndPayload) => void
  onVadMisfire?: (channel: SpeakerChannel) => void
}

export function useDualSileroVad(options: UseDualSileroVadOptions) {
  const {
    vadConfig,
    frameSamples,
    configUpdateDebounceMs = DEFAULT_VAD_CONFIG_DEBOUNCE_MS,
    createProcessor,
    onSpeechStart,
    onSpeechConfirmed,
    onSpeechAudio,
    onSpeechEnd,
    onVadMisfire
  } = options

  const callbacksRef = useRef({
    onSpeechStart,
    onSpeechConfirmed,
    onSpeechAudio,
    onSpeechEnd,
    onVadMisfire,
    createProcessor
  })
  callbacksRef.current = {
    onSpeechStart,
    onSpeechConfirmed,
    onSpeechAudio,
    onSpeechEnd,
    onVadMisfire,
    createProcessor
  }

  const vadConfigRef = useRef(vadConfig)
  vadConfigRef.current = vadConfig

  const [isReady, setIsReady] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const controllerRef = useRef<DualSileroVadController | null>(null)
  const initializedControllerRef = useRef<DualSileroVadController | null>(null)

  const getController = useCallback(() => {
    if (!controllerRef.current) {
      controllerRef.current = new DualSileroVadController({
        vadConfig: vadConfigRef.current,
        frameSamples,
        createProcessor: callbacksRef.current.createProcessor,
        onSpeechStart: (ch, t) => callbacksRef.current.onSpeechStart?.(ch, t),
        onSpeechConfirmed: (ch, t) => callbacksRef.current.onSpeechConfirmed?.(ch, t),
        onSpeechAudio: (ch, audio) => callbacksRef.current.onSpeechAudio?.(ch, audio),
        onSpeechEnd: (ch, p) => callbacksRef.current.onSpeechEnd?.(ch, p),
        onVadMisfire: (ch) => callbacksRef.current.onVadMisfire?.(ch)
      })
    }
    return controllerRef.current
  }, [frameSamples])

  useEffect(() => {
    const controller = getController()
    return () => {
      if (controllerRef.current === controller) {
        controllerRef.current = null
      }
      if (initializedControllerRef.current === controller) {
        initializedControllerRef.current = null
      }
      void controller.dispose()
    }
  }, [getController])

  useEffect(() => {
    let cancelled = false
    const controller = getController()
    const isInitialForController = initializedControllerRef.current !== controller
    initializedControllerRef.current = controller

    setIsReady(false)
    setError(null)

    const applyUpdate = () => {
      if (cancelled) return
      controller
        .updateConfig(vadConfig)
        .then(() => {
          if (!cancelled) setIsReady(true)
        })
        .catch((err) => {
          if (!cancelled) {
            setError(err instanceof Error ? err.message : 'Failed to initialize Silero VAD')
          }
        })
    }

    if (isInitialForController || configUpdateDebounceMs <= 0) {
      applyUpdate()
      return () => {
        cancelled = true
      }
    }

    const timerId = setTimeout(applyUpdate, configUpdateDebounceMs)
    return () => {
      cancelled = true
      clearTimeout(timerId)
    }
  }, [
    getController,
    configUpdateDebounceMs,
    vadConfig.positiveSpeechThreshold,
    vadConfig.negativeSpeechThreshold,
    vadConfig.redemptionMs,
    vadConfig.minSpeechMs,
    vadConfig.preSpeechPadMs
  ])

  const processStereoFrame = useCallback(
    async (clientSamples: Float32Array, managerSamples: Float32Array, timestampMs: number) => {
      await getController().processStereoFrame(clientSamples, managerSamples, timestampMs)
    },
    [getController]
  )

  const reset = useCallback(() => {
    getController().reset()
  }, [getController])

  const flush = useCallback(
    async (timestampMs?: number) => {
      await getController().flush(timestampMs)
    },
    [getController]
  )

  return {
    isReady,
    error,
    processStereoFrame,
    reset,
    flush
  }
}
