import { useCallback, useEffect, useRef, useState } from 'react'

export const TARGET_SAMPLE_RATE = 16000
export const DEFAULT_FRAME_DURATION_MS = 32 // 512 samples @ 16 kHz

export interface StereoAudioFrame {
  client: Float32Array
  manager: Float32Array
  clientPcm16: Uint8Array
  managerPcm16: Uint8Array
  timestampMs: number
  clientLevel: number
  managerLevel: number
}

export interface LoadedAudioInfo {
  fileName: string
  durationSec: number
  sampleRate: number
  numberOfChannels: number
  isMono: boolean
  warning: string | null
}

export interface StereoPlayerState {
  fileName: string | null
  isPlaying: boolean
  isLoading: boolean
  durationSec: number
  currentTimeSec: number
  isMono: boolean
  warning: string | null
  levels: { client: number; manager: number }
}

export interface StereoPlayerEngineOptions {
  createAudioContext?: () => AudioContext
  now?: () => number
  frameDurationMs?: number
  swapChannels?: boolean
  onFrame?: (frame: StereoAudioFrame) => void
  onStateChange?: (state: StereoPlayerState) => void
  onEnded?: () => void
}

/** Routes left and right channels to client/manager, swapping when requested. */
export function routeStereoChannels(
  left: Float32Array,
  right: Float32Array,
  swapChannels: boolean
): { client: Float32Array; manager: Float32Array } {
  return swapChannels
    ? { client: right, manager: left }
    : { client: left, manager: right }
}

/** Resamples mono Float32 PCM from sourceRate to targetRate using linear interpolation. */
export function resampleLinear(
  samples: Float32Array,
  sourceRate: number,
  targetRate: number
): Float32Array {
  if (samples.length === 0 || sourceRate <= 0 || targetRate <= 0) {
    return new Float32Array(0)
  }
  if (sourceRate === targetRate) {
    return samples
  }

  const ratio = sourceRate / targetRate
  const outputLength = Math.max(1, Math.round(samples.length / ratio))
  const output = new Float32Array(outputLength)

  for (let i = 0; i < outputLength; i++) {
    const srcPos = i * ratio
    const idx0 = Math.floor(srcPos)
    const idx1 = Math.min(idx0 + 1, samples.length - 1)
    const frac = srcPos - idx0
    output[i] = samples[idx0] * (1 - frac) + samples[idx1] * frac
  }

  return output
}

/** Converts normalized Float32 [-1, 1] samples into little-endian signed 16-bit PCM bytes. */
export function float32ToPcm16(samples: Float32Array): Uint8Array {
  const buffer = new ArrayBuffer(samples.length * 2)
  const view = new DataView(buffer)

  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]))
    const int16 = clamped < 0 ? Math.round(clamped * 32768) : Math.round(clamped * 32767)
    view.setInt16(i * 2, int16, true)
  }

  return new Uint8Array(buffer)
}

/** Computes normalized RMS amplitude in [0, 1] for UI level meters. */
export function computeRmsLevel(samples: Float32Array): number {
  if (samples.length === 0) return 0
  let sumSq = 0
  for (let i = 0; i < samples.length; i++) {
    sumSq += samples[i] * samples[i]
  }
  return Math.min(1, Math.sqrt(sumSq / samples.length))
}

function defaultCreateAudioContext(): AudioContext {
  const Ctor =
    (globalThis as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext })
      .AudioContext ??
    (globalThis as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!Ctor) {
    throw new Error('Web Audio API (AudioContext) is not available in this environment')
  }
  return new Ctor()
}

function defaultNowMs(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now()
}

export class StereoPlayerEngine {
  private readonly createAudioContext: () => AudioContext
  private readonly now: () => number
  private readonly frameDurationMs: number
  private readonly onFrame?: (frame: StereoAudioFrame) => void
  private readonly onStateChange?: (state: StereoPlayerState) => void
  private readonly onEnded?: () => void

  private ctx: AudioContext | null = null
  private audioBuffer: AudioBuffer | null = null
  private sourceNode: AudioBufferSourceNode | null = null
  private left16k: Float32Array = new Float32Array(0)
  private right16k: Float32Array = new Float32Array(0)

  private swapChannels: boolean
  private playStartOffsetSec = 0
  private sampleCursor = 0
  private timerId: ReturnType<typeof setInterval> | null = null

  private disposed = false
  private loadEpoch = 0
  private playbackEpoch = 0
  private playPromise: Promise<void> | null = null
  private playEpochForPromise = 0

  private playAnchorCursor = 0
  private playStartWallMs = 0
  private initialCtxTime = 0
  private ctxTimeObservedMoving = false

  private state: StereoPlayerState = {
    fileName: null,
    isPlaying: false,
    isLoading: false,
    durationSec: 0,
    currentTimeSec: 0,
    isMono: false,
    warning: null,
    levels: { client: 0, manager: 0 }
  }

  constructor(options: StereoPlayerEngineOptions = {}) {
    this.createAudioContext = options.createAudioContext ?? defaultCreateAudioContext
    this.now = options.now ?? defaultNowMs
    this.frameDurationMs = options.frameDurationMs ?? DEFAULT_FRAME_DURATION_MS
    this.swapChannels = options.swapChannels ?? false
    this.onFrame = options.onFrame
    this.onStateChange = options.onStateChange
    this.onEnded = options.onEnded
  }

  getState(): StereoPlayerState {
    return this.state
  }

  setSwapChannels(swap: boolean): void {
    this.swapChannels = swap
  }

  private ensureContext(): AudioContext {
    if (!this.ctx) {
      this.ctx = this.createAudioContext()
    }
    return this.ctx
  }

  private emitState(patch: Partial<StereoPlayerState>): void {
    if (this.disposed) return
    this.state = { ...this.state, ...patch }
    this.onStateChange?.(this.state)
  }

  async loadFile(file: File): Promise<LoadedAudioInfo> {
    const buffer = await file.arrayBuffer()
    return this.loadArrayBuffer(buffer, file.name)
  }

  async loadArrayBuffer(arrayBuffer: ArrayBuffer, fileName = 'audio'): Promise<LoadedAudioInfo> {
    if (this.disposed) {
      throw new Error('StereoPlayerEngine has been disposed')
    }
    const epoch = ++this.loadEpoch
    this.stop()
    this.emitState({ isLoading: true, warning: null })

    try {
      const ctx = this.ensureContext()
      const decoded = await ctx.decodeAudioData(arrayBuffer)
      if (this.disposed || epoch !== this.loadEpoch) {
        throw new Error('Audio load was cancelled or superseded')
      }
      this.audioBuffer = decoded

      const isMono = decoded.numberOfChannels < 2
      const leftRaw = decoded.getChannelData(0)
      const rightRaw = isMono ? leftRaw : decoded.getChannelData(1)

      this.left16k = resampleLinear(leftRaw, decoded.sampleRate, TARGET_SAMPLE_RATE)
      this.right16k = isMono ? this.left16k : resampleLinear(rightRaw, decoded.sampleRate, TARGET_SAMPLE_RATE)
      this.playStartOffsetSec = 0
      this.sampleCursor = 0

      const warning = isMono
        ? 'Файл одноканальный (моно): разделение ролей клиент/менеджер не гарантируется.'
        : null

      this.emitState({
        fileName,
        isLoading: false,
        isPlaying: false,
        durationSec: decoded.duration,
        currentTimeSec: 0,
        isMono,
        warning,
        levels: { client: 0, manager: 0 }
      })

      return {
        fileName,
        durationSec: decoded.duration,
        sampleRate: decoded.sampleRate,
        numberOfChannels: decoded.numberOfChannels,
        isMono,
        warning
      }
    } catch (err) {
      if (!this.disposed && epoch === this.loadEpoch) {
        this.emitState({ isLoading: false })
      }
      throw err
    }
  }

  async play(): Promise<void> {
    if (this.disposed || !this.audioBuffer || this.state.isPlaying) return
    if (this.playPromise) {
      return this.playPromise
    }

    const epoch = ++this.playbackEpoch
    const run = async (): Promise<void> => {
      try {
        const ctx = this.ensureContext()
        if (ctx.state === 'suspended') {
          await ctx.resume()
        }

        if (this.disposed || epoch !== this.playbackEpoch || !this.audioBuffer) {
          return
        }

        this.startSourceAndTimer(ctx)
      } finally {
        if (this.playEpochForPromise === epoch) {
          this.playPromise = null
        }
      }
    }

    this.playEpochForPromise = epoch
    this.playPromise = run()
    return this.playPromise
  }

  pause(): void {
    const wasActive = this.state.isPlaying || this.playPromise !== null
    if (!wasActive) return

    this.playbackEpoch += 1
    this.playPromise = null
    this.stopSourceNode()
    this.stopTimer()
    this.playStartOffsetSec = this.sampleCursor / TARGET_SAMPLE_RATE
    this.emitState({
      isPlaying: false,
      currentTimeSec: this.playStartOffsetSec,
      levels: { client: 0, manager: 0 }
    })
  }

  seek(timeSec: number): void {
    if (this.disposed || !this.audioBuffer) return
    const shouldResume = this.state.isPlaying || this.playPromise !== null

    this.playbackEpoch += 1
    this.playPromise = null
    this.stopSourceNode()
    this.stopTimer()

    const clamped = Math.max(0, Math.min(timeSec, this.audioBuffer.duration))
    this.playStartOffsetSec = clamped
    this.sampleCursor = Math.min(this.left16k.length, Math.floor(clamped * TARGET_SAMPLE_RATE))

    if (!shouldResume) {
      this.emitState({ isPlaying: false, currentTimeSec: clamped })
      return
    }

    const ctx = this.ensureContext()
    if (ctx.state !== 'suspended') {
      this.startSourceAndTimer(ctx)
      return
    }

    this.emitState({ isPlaying: false, currentTimeSec: clamped })
    void this.play()
  }

  stop(): void {
    this.playbackEpoch += 1
    this.playPromise = null
    this.stopSourceNode()
    this.stopTimer()
    this.playStartOffsetSec = 0
    this.sampleCursor = 0
    if (this.state.isPlaying || this.state.currentTimeSec !== 0) {
      this.emitState({
        isPlaying: false,
        currentTimeSec: 0,
        levels: { client: 0, manager: 0 }
      })
    }
  }

  /**
   * Advances playback stream by `elapsedMs` and emits a 16 kHz stereo frame.
   * Called automatically by the playback timer and exposed for deterministic testing.
   */
  stepPlayback(elapsedMs: number = this.frameDurationMs): StereoAudioFrame | null {
    if (!this.state.isPlaying || !this.audioBuffer) return null

    const samplesToEmit = Math.max(1, Math.round((elapsedMs / 1000) * TARGET_SAMPLE_RATE))
    return this.emitSamples(samplesToEmit)
  }

  dispose(): void {
    this.loadEpoch += 1
    this.stop()
    this.disposed = true
    if (this.ctx) {
      void this.ctx.close()
      this.ctx = null
    }
    this.audioBuffer = null
    this.left16k = new Float32Array(0)
    this.right16k = new Float32Array(0)
  }

  private startSourceAndTimer(ctx: AudioContext): void {
    if (!this.audioBuffer || this.disposed) return

    this.stopSourceNode()
    this.stopTimer()

    const offsetSec = Math.max(0, Math.min(this.playStartOffsetSec, this.audioBuffer.duration))
    this.sampleCursor = Math.min(this.left16k.length, Math.floor(offsetSec * TARGET_SAMPLE_RATE))

    const source = ctx.createBufferSource()
    source.buffer = this.audioBuffer
    source.connect(ctx.destination)
    source.onended = () => {
      if (this.sourceNode === source && this.state.isPlaying && !this.disposed) {
        this.flushRemainingAndFinish()
      }
    }
    source.start(0, offsetSec)
    this.sourceNode = source

    this.resetClockAnchor(ctx)
    this.emitState({
      isPlaying: true,
      currentTimeSec: this.sampleCursor / TARGET_SAMPLE_RATE
    })
    this.startTimer()

    if (this.sampleCursor >= this.left16k.length) {
      this.finishPlayback()
    }
  }

  private resetClockAnchor(ctx: AudioContext): void {
    this.playAnchorCursor = this.sampleCursor
    this.playStartWallMs = this.now()
    this.initialCtxTime = ctx.currentTime
    this.ctxTimeObservedMoving = false
  }

  private syncPlaybackToClock(): void {
    if (!this.state.isPlaying || !this.audioBuffer || !this.ctx || this.disposed) return

    const currentCtxTime = this.ctx.currentTime
    if (currentCtxTime > this.initialCtxTime) {
      this.ctxTimeObservedMoving = true
    }

    const elapsedSec = this.ctxTimeObservedMoving
      ? Math.max(0, currentCtxTime - this.initialCtxTime)
      : Math.max(0, (this.now() - this.playStartWallMs) / 1000)

    const targetCursor = Math.min(
      this.left16k.length,
      this.playAnchorCursor + Math.round(elapsedSec * TARGET_SAMPLE_RATE)
    )

    let remainingSamples = targetCursor - this.sampleCursor
    if (remainingSamples <= 0) return

    const expectedEpoch = this.playbackEpoch
    const frameSamples = Math.max(1, Math.round((this.frameDurationMs / 1000) * TARGET_SAMPLE_RATE))
    while (remainingSamples > 0 && this.state.isPlaying && expectedEpoch === this.playbackEpoch) {
      const batchSamples = Math.min(remainingSamples, frameSamples)
      this.emitSamples(batchSamples)
      remainingSamples -= batchSamples
    }
  }

  private flushRemainingAndFinish(): void {
    if (!this.state.isPlaying || this.disposed) return

    const expectedEpoch = this.playbackEpoch
    if (this.sampleCursor < this.left16k.length) {
      const frameSamples = Math.max(1, Math.round((this.frameDurationMs / 1000) * TARGET_SAMPLE_RATE))
      while (
        this.state.isPlaying &&
        expectedEpoch === this.playbackEpoch &&
        this.sampleCursor < this.left16k.length
      ) {
        const batchSamples = Math.min(frameSamples, this.left16k.length - this.sampleCursor)
        this.emitSamples(batchSamples)
      }
      return
    }

    this.finishPlayback()
  }

  private emitSamples(samplesToEmit: number): StereoAudioFrame | null {
    if (!this.state.isPlaying || !this.audioBuffer || this.disposed) return null

    if (this.sampleCursor >= this.left16k.length) {
      this.finishPlayback()
      return null
    }

    const endCursor = Math.min(this.sampleCursor + samplesToEmit, this.left16k.length)
    const leftSlice = this.left16k.slice(this.sampleCursor, endCursor)
    const rightSlice = this.right16k.slice(this.sampleCursor, endCursor)
    const { client, manager } = routeStereoChannels(leftSlice, rightSlice, this.swapChannels)

    const timestampMs = (this.sampleCursor / TARGET_SAMPLE_RATE) * 1000
    const clientLevel = computeRmsLevel(client)
    const managerLevel = computeRmsLevel(manager)

    const frame: StereoAudioFrame = {
      client,
      manager,
      clientPcm16: float32ToPcm16(client),
      managerPcm16: float32ToPcm16(manager),
      timestampMs,
      clientLevel,
      managerLevel
    }

    this.sampleCursor = endCursor
    this.playStartOffsetSec = this.sampleCursor / TARGET_SAMPLE_RATE
    this.emitState({
      currentTimeSec: this.playStartOffsetSec,
      levels: { client: clientLevel, manager: managerLevel }
    })

    this.onFrame?.(frame)

    if (this.sampleCursor >= this.left16k.length && this.state.isPlaying) {
      this.finishPlayback()
    }

    return frame
  }

  private finishPlayback(): void {
    this.playbackEpoch += 1
    this.playPromise = null
    this.stopSourceNode()
    this.stopTimer()
    this.playStartOffsetSec = 0
    this.sampleCursor = 0
    this.emitState({
      isPlaying: false,
      currentTimeSec: 0,
      levels: { client: 0, manager: 0 }
    })
    if (!this.disposed) {
      this.onEnded?.()
    }
  }

  private stopSourceNode(): void {
    if (!this.sourceNode) return
    try {
      this.sourceNode.onended = null
      this.sourceNode.stop()
      this.sourceNode.disconnect()
    } catch {
      // Source node may already be stopped
    }
    this.sourceNode = null
  }

  private startTimer(): void {
    this.stopTimer()
    this.timerId = setInterval(() => {
      this.syncPlaybackToClock()
    }, this.frameDurationMs)
  }

  private stopTimer(): void {
    if (this.timerId !== null) {
      clearInterval(this.timerId)
      this.timerId = null
    }
  }
}

export interface UseStereoPlayerOptions {
  swapChannels?: boolean
  frameDurationMs?: number
  createAudioContext?: () => AudioContext
  onFrame?: (frame: StereoAudioFrame) => void
  onEnded?: () => void
}

export function useStereoPlayer(options: UseStereoPlayerOptions = {}) {
  const {
    swapChannels = false,
    frameDurationMs = DEFAULT_FRAME_DURATION_MS,
    createAudioContext,
    onFrame,
    onEnded
  } = options
  const onFrameRef = useRef(onFrame)
  onFrameRef.current = onFrame
  const onEndedRef = useRef(onEnded)
  onEndedRef.current = onEnded
  const swapChannelsRef = useRef(swapChannels)
  swapChannelsRef.current = swapChannels
  const createAudioContextRef = useRef(createAudioContext)
  createAudioContextRef.current = createAudioContext

  const engineRef = useRef<StereoPlayerEngine | null>(null)
  const [state, setState] = useState<StereoPlayerState>(() => ({
    fileName: null,
    isPlaying: false,
    isLoading: false,
    durationSec: 0,
    currentTimeSec: 0,
    isMono: false,
    warning: null,
    levels: { client: 0, manager: 0 }
  }))

  const getEngine = useCallback(() => {
    if (!engineRef.current) {
      engineRef.current = new StereoPlayerEngine({
        frameDurationMs,
        swapChannels: swapChannelsRef.current,
        createAudioContext: createAudioContextRef.current
          ? () => createAudioContextRef.current!()
          : undefined,
        onFrame: (frame) => onFrameRef.current?.(frame),
        onStateChange: (next) => setState(next),
        onEnded: () => onEndedRef.current?.()
      })
    }
    return engineRef.current
  }, [frameDurationMs])

  useEffect(() => {
    const engine = getEngine()
    engine.setSwapChannels(swapChannels)
  }, [getEngine, swapChannels])

  useEffect(() => {
    const engine = getEngine()
    return () => {
      engine.dispose()
      if (engineRef.current === engine) {
        engineRef.current = null
      }
    }
  }, [getEngine])

  const loadFile = useCallback(
    async (file: File) => {
      return getEngine().loadFile(file)
    },
    [getEngine]
  )

  const play = useCallback(async () => {
    return getEngine().play()
  }, [getEngine])

  const pause = useCallback(() => {
    getEngine().pause()
  }, [getEngine])

  const seek = useCallback(
    (timeSec: number) => {
      getEngine().seek(timeSec)
    },
    [getEngine]
  )

  const stop = useCallback(() => {
    getEngine().stop()
  }, [getEngine])

  return {
    ...state,
    swapChannels,
    loadFile,
    play,
    pause,
    seek,
    stop
  }
}
