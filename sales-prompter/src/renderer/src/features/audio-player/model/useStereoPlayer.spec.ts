import { describe, expect, it, vi } from 'vitest'
import {
  StereoPlayerEngine,
  float32ToPcm16,
  resampleLinear,
  routeStereoChannels,
  type StereoAudioFrame
} from './useStereoPlayer'

function createFakeAudioBuffer(channels: Float32Array[], sampleRate: number): AudioBuffer {
  const length = channels[0]?.length ?? 0
  return {
    numberOfChannels: channels.length,
    sampleRate,
    length,
    duration: length / sampleRate,
    getChannelData: (ch: number) => channels[ch] ?? new Float32Array(length),
    copyFromChannel: () => {},
    copyToChannel: () => {}
  } as unknown as AudioBuffer
}

function createFakeAudioContext(decodedBuffer: AudioBuffer) {
  const sourceNode = {
    buffer: null as AudioBuffer | null,
    onended: null as (() => void) | null,
    connect: vi.fn(),
    disconnect: vi.fn(),
    start: vi.fn(),
    stop: vi.fn()
  }

  const ctx = {
    sampleRate: decodedBuffer.sampleRate,
    currentTime: 0,
    state: 'running' as AudioContextState,
    destination: {} as AudioDestinationNode,
    decodeAudioData: vi.fn(async () => decodedBuffer),
    createBufferSource: vi.fn(() => sourceNode),
    resume: vi.fn(async () => {}),
    suspend: vi.fn(async () => {}),
    close: vi.fn(async () => {})
  }

  return { ctx: ctx as unknown as AudioContext, sourceNode, rawCtx: ctx }
}

describe('useStereoPlayer / StereoPlayerEngine', () => {
  it('routes L->client and R->manager by default and swaps when swapChannels is true', () => {
    const left = new Float32Array([0.1, 0.2])
    const right = new Float32Array([-0.3, -0.4])

    const normal = routeStereoChannels(left, right, false)
    expect(Array.from(normal.client)).toEqual(Array.from(left))
    expect(Array.from(normal.manager)).toEqual(Array.from(right))

    const swapped = routeStereoChannels(left, right, true)
    expect(Array.from(swapped.client)).toEqual(Array.from(right))
    expect(Array.from(swapped.manager)).toEqual(Array.from(left))
  })

  it('resamples 48 kHz audio down to 16 kHz and converts Float32 to PCM16 Uint8Array', () => {
    // 480 samples at 48 kHz = 10 ms -> 160 samples at 16 kHz
    const input = new Float32Array(480).fill(0.5)
    const resampled = resampleLinear(input, 48000, 16000)
    expect(resampled.length).toBe(160)
    expect(resampled[0]).toBeCloseTo(0.5, 4)

    const pcm = float32ToPcm16(new Float32Array([0, 1, -1]))
    expect(pcm).toBeInstanceOf(Uint8Array)
    expect(pcm.byteLength).toBe(6)
    const view = new DataView(pcm.buffer, pcm.byteOffset, pcm.byteLength)
    expect(view.getInt16(0, true)).toBe(0)
    expect(view.getInt16(2, true)).toBe(32767)
    expect(view.getInt16(4, true)).toBe(-32768)
  })

  it('decodes stereo file, emits 16 kHz L/R frames synchronously with playback, and respects swapChannels', async () => {
    const sampleRate = 32000
    const left = new Float32Array(3200).fill(0.25) // 100 ms
    const right = new Float32Array(3200).fill(-0.25)
    const buffer = createFakeAudioBuffer([left, right], sampleRate)
    const { ctx, sourceNode } = createFakeAudioContext(buffer)

    const emitted: StereoAudioFrame[] = []
    const engine = new StereoPlayerEngine({
      createAudioContext: () => ctx,
      frameDurationMs: 50,
      onFrame: (frame) => emitted.push(frame)
    })

    const arrayBuffer = new ArrayBuffer(16)
    const info = await engine.loadArrayBuffer(arrayBuffer, 'call.wav')

    expect(info.isMono).toBe(false)
    expect(info.warning).toBeNull()
    expect(info.durationSec).toBeCloseTo(0.1, 4)

    await engine.play()
    expect(sourceNode.start).toHaveBeenCalledWith(0, 0)

    // Simulate 2 playback ticks of 50 ms each
    engine.stepPlayback(50)
    expect(emitted.length).toBe(1)
    expect(emitted[0].client.length).toBe(800) // 50 ms * 16 kHz
    expect(emitted[0].manager.length).toBe(800)
    expect(emitted[0].client[0]).toBeCloseTo(0.25, 3)
    expect(emitted[0].manager[0]).toBeCloseTo(-0.25, 3)
    expect(emitted[0].clientPcm16.byteLength).toBe(1600)

    engine.setSwapChannels(true)
    engine.stepPlayback(50)
    expect(emitted.length).toBe(2)
    expect(emitted[1].client[0]).toBeCloseTo(-0.25, 3)
    expect(emitted[1].manager[0]).toBeCloseTo(0.25, 3)

    engine.dispose()
  })

  it('warns when a mono audio file is loaded', async () => {
    const mono = new Float32Array(1600).fill(0.1)
    const buffer = createFakeAudioBuffer([mono], 16000)
    const { ctx } = createFakeAudioContext(buffer)

    const engine = new StereoPlayerEngine({
      createAudioContext: () => ctx
    })

    const info = await engine.loadArrayBuffer(new ArrayBuffer(8), 'mono.wav')
    expect(info.isMono).toBe(true)
    expect(info.warning).toMatch(/моно|одноканальн/i)

    engine.dispose()
  })

  it('invokes onEnded when playback finishes', async () => {
    const sampleRate = 16000
    const left = new Float32Array(800).fill(0.1) // 50 ms
    const right = new Float32Array(800).fill(-0.1)
    const buffer = createFakeAudioBuffer([left, right], sampleRate)
    const { ctx } = createFakeAudioContext(buffer)

    const onEnded = vi.fn()
    const engine = new StereoPlayerEngine({
      createAudioContext: () => ctx,
      frameDurationMs: 50,
      onEnded
    })

    await engine.loadArrayBuffer(new ArrayBuffer(8), 'short.wav')
    await engine.play()
    engine.stepPlayback(50)

    expect(onEnded).toHaveBeenCalledTimes(1)
    expect(engine.getState().isPlaying).toBe(false)

    engine.dispose()
  })

  it('deduplicates concurrent play() calls while ctx.resume() is pending', async () => {
    const sampleRate = 16000
    const left = new Float32Array(1600).fill(0.1)
    const right = new Float32Array(1600).fill(-0.1)
    const buffer = createFakeAudioBuffer([left, right], sampleRate)
    const { ctx, rawCtx } = createFakeAudioContext(buffer)

    let resolveResume!: () => void
    rawCtx.state = 'suspended'
    rawCtx.resume = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveResume = () => {
            rawCtx.state = 'running'
            resolve()
          }
        })
    )

    const engine = new StereoPlayerEngine({ createAudioContext: () => ctx })
    await engine.loadArrayBuffer(new ArrayBuffer(8), 'race.wav')

    const p1 = engine.play()
    const p2 = engine.play()
    expect(rawCtx.resume).toHaveBeenCalledTimes(1)

    resolveResume()
    await Promise.all([p1, p2])

    expect(rawCtx.createBufferSource).toHaveBeenCalledTimes(1)
    expect(engine.getState().isPlaying).toBe(true)
    engine.dispose()
  })

  it('cancels pending async play() when pause(), stop(), or dispose() is called before ctx.resume() resolves', async () => {
    const sampleRate = 16000
    const left = new Float32Array(3200).fill(0.1)
    const right = new Float32Array(3200).fill(-0.1)
    const buffer = createFakeAudioBuffer([left, right], sampleRate)
    const { ctx, rawCtx } = createFakeAudioContext(buffer)

    let resolveResume!: () => void
    rawCtx.state = 'suspended'
    rawCtx.resume = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveResume = () => {
            rawCtx.state = 'running'
            resolve()
          }
        })
    )

    const engine = new StereoPlayerEngine({ createAudioContext: () => ctx })
    await engine.loadArrayBuffer(new ArrayBuffer(8), 'pause-race.wav')

    const playPromise = engine.play()
    engine.pause()
    resolveResume()
    await playPromise

    expect(rawCtx.createBufferSource).not.toHaveBeenCalled()
    expect(engine.getState().isPlaying).toBe(false)

    // Dispose during pending resume must also stay safe and not start playback
    rawCtx.state = 'suspended'
    let resolveSecondResume!: () => void
    rawCtx.resume = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveSecondResume = () => {
            rawCtx.state = 'running'
            resolve()
          }
        })
    )
    const playPromise2 = engine.play()
    engine.dispose()
    resolveSecondResume()
    await expect(playPromise2).resolves.toBeUndefined()
    expect(rawCtx.createBufferSource).not.toHaveBeenCalled()
  })

  it('preserves playback and seeks to latest offset across rapid seek() calls while resuming', async () => {
    const sampleRate = 16000
    const left = new Float32Array(16000 * 10).fill(0.1) // 10 s
    const right = new Float32Array(16000 * 10).fill(-0.1)
    const buffer = createFakeAudioBuffer([left, right], sampleRate)
    const { ctx, rawCtx } = createFakeAudioContext(buffer)

    const sourceStarts: number[] = []
    rawCtx.createBufferSource = vi.fn(() => {
      const node = {
        buffer: null as AudioBuffer | null,
        onended: null as (() => void) | null,
        connect: vi.fn(),
        disconnect: vi.fn(),
        start: vi.fn((_when?: number, offset?: number) => {
          sourceStarts.push(offset ?? 0)
        }),
        stop: vi.fn()
      }
      return node
    })

    const resumeResolvers: Array<() => void> = []
    rawCtx.state = 'suspended'
    rawCtx.resume = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resumeResolvers.push(() => {
            rawCtx.state = 'running'
            resolve()
          })
        })
    )

    const engine = new StereoPlayerEngine({ createAudioContext: () => ctx })
    await engine.loadArrayBuffer(new ArrayBuffer(8), 'seek-race.wav')

    const pPlay = engine.play()
    engine.seek(3)
    engine.seek(7)

    // Resolve all pending resume calls
    for (const r of resumeResolvers) r()
    await pPlay
    await vi.waitFor(() => {
      expect(engine.getState().isPlaying).toBe(true)
    })

    expect(sourceStarts).toEqual([7])
    expect(engine.getState().currentTimeSec).toBe(7)
    engine.dispose()
  })

  it('keeps frames synchronized with clock under timer stall/jitter and flushes trailing samples on source.onended', async () => {
    vi.useFakeTimers()
    try {
      let wallMs = 1000
      const sampleRate = 16000
      // 160 ms total = 2560 samples
      const left = new Float32Array(2560).fill(0.2)
      const right = new Float32Array(2560).fill(-0.2)
      const buffer = createFakeAudioBuffer([left, right], sampleRate)
      const { ctx, sourceNode } = createFakeAudioContext(buffer)

      const emitted: StereoAudioFrame[] = []
      const onEnded = vi.fn()
      const engine = new StereoPlayerEngine({
        createAudioContext: () => ctx,
        now: () => wallMs,
        frameDurationMs: 32,
        onFrame: (frame) => emitted.push(frame),
        onEnded
      })

      await engine.loadArrayBuffer(new ArrayBuffer(8), 'jitter.wav')
      await engine.play()

      // Simulate main-thread stall: wall clock jumped 96 ms when first 32 ms interval fires
      wallMs += 96
      vi.advanceTimersByTime(32)

      const emittedAfterStall = emitted.reduce((sum, f) => sum + f.client.length, 0)
      expect(emittedAfterStall).toBe(1536) // 96 ms * 16 kHz = 1536 samples caught up

      // Simulate source.onended firing before remaining 64 ms timer ticks run
      sourceNode.onended?.()

      const totalEmitted = emitted.reduce((sum, f) => sum + f.client.length, 0)
      expect(totalEmitted).toBe(2560)
      expect(onEnded).toHaveBeenCalledTimes(1)
      expect(engine.getState().isPlaying).toBe(false)

      engine.dispose()
    } finally {
      vi.useRealTimers()
    }
  })
})
