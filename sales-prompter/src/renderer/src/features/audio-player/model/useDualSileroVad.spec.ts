import { describe, expect, it, vi } from 'vitest'
import { FrameProcessor, Message, type FrameProcessorOptions } from '@ricky0123/vad-web'
import { DEFAULT_VAD_CONFIG, type SpeakerChannel, type VadConfig } from '@shared/contracts'
import { DualSileroVadController, msToVadFrames } from './useDualSileroVad'

function createMockSileroProcessor(
  probSequence: number[],
  options: FrameProcessorOptions
): FrameProcessor {
  let idx = 0
  const modelProcess = vi.fn(async () => {
    const isSpeech = probSequence[Math.min(idx, probSequence.length - 1)] ?? 0
    idx++
    return { isSpeech, notSpeech: 1 - isSpeech }
  })
  const modelReset = vi.fn()
  return new FrameProcessor(modelProcess, modelReset, options)
}

describe('useDualSileroVad / DualSileroVadController', () => {
  it('converts ms parameters to frame counts for 16 kHz Silero frames', () => {
    // 512 samples @ 16 kHz = 32 ms per frame
    expect(msToVadFrames(400, 512)).toBe(13)
    expect(msToVadFrames(250, 512)).toBe(8)
    expect(msToVadFrames(0, 512)).toBe(1)
  })

  it('processes L (client) and R (manager) independently and records T0/T1 on speech_end', async () => {
    const events: Array<{ type: string; channel: SpeakerChannel; t0?: number; t1?: number }> = []

    const config: VadConfig = {
      ...DEFAULT_VAD_CONFIG,
      positiveSpeechThreshold: 0.6,
      negativeSpeechThreshold: 0.3,
      redemptionMs: 64, // 2 frames @ 512 samples (32 ms/frame)
      minSpeechMs: 64, // 2 frames
      preSpeechPadMs: 32
    }

    // Client: 3 speech frames (0.9) followed by 3 silence frames (0.1)
    // Manager: all silence (0.05)
    const clientProbs = [0.9, 0.9, 0.9, 0.1, 0.1, 0.1]
    const managerProbs = [0.05, 0.05, 0.05, 0.05, 0.05, 0.05]

    const controller = new DualSileroVadController({
      vadConfig: config,
      frameSamples: 512,
      createProcessor: (channel, opts) =>
        createMockSileroProcessor(channel === 'client' ? clientProbs : managerProbs, opts),
      onSpeechStart: (channel, tStartMs) => {
        events.push({ type: 'speech_start', channel, t0: tStartMs })
      },
      onSpeechEnd: (channel, payload) => {
        events.push({
          type: 'speech_end',
          channel,
          t0: payload.t0SilenceStartMs,
          t1: payload.t1VadEndMs
        })
      }
    })

    await controller.init()

    const frame = new Float32Array(512).fill(0.1)
    for (let i = 0; i < 6; i++) {
      await controller.processStereoFrame(frame, frame, i * 32)
    }

    const clientStarts = events.filter((e) => e.channel === 'client' && e.type === 'speech_start')
    const clientEnds = events.filter((e) => e.channel === 'client' && e.type === 'speech_end')
    const managerEvents = events.filter((e) => e.channel === 'manager')

    expect(clientStarts).toHaveLength(1)
    expect(clientEnds).toHaveLength(1)
    // First silence frame is at i=3 (96 ms) -> T0 = 96; T1 >= T0
    expect(clientEnds[0].t0).toBe(96)
    expect(clientEnds[0].t1!).toBeGreaterThan(clientEnds[0].t0!)
    expect(managerEvents).toHaveLength(0)
  })

  it('ignores brief pauses shorter than redemptionMs and filters short noises < minSpeechMs', async () => {
    const speechEnds: SpeakerChannel[] = []
    const misfires: SpeakerChannel[] = []

    const config: VadConfig = {
      ...DEFAULT_VAD_CONFIG,
      positiveSpeechThreshold: 0.6,
      negativeSpeechThreshold: 0.3,
      redemptionMs: 96, // 3 frames @ 32 ms
      minSpeechMs: 96, // 3 frames
      preSpeechPadMs: 32
    }

    // Client: 2 speech frames, 1 brief pause (shorter than 3 redemption frames), 2 speech frames, then 4 silence frames -> single utterance!
    const clientProbs = [0.9, 0.9, 0.1, 0.9, 0.9, 0.1, 0.1, 0.1, 0.1]
    // Manager: 1 short noise spike (< minSpeechMs=3 frames), then silence -> misfire, no speech_end!
    const managerProbs = [0.9, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1]

    const controller = new DualSileroVadController({
      vadConfig: config,
      frameSamples: 512,
      createProcessor: (channel, opts) =>
        createMockSileroProcessor(channel === 'client' ? clientProbs : managerProbs, opts),
      onSpeechEnd: (channel) => speechEnds.push(channel),
      onVadMisfire: (channel) => misfires.push(channel)
    })

    await controller.init()

    const frame = new Float32Array(512).fill(0.1)
    for (let i = 0; i < 9; i++) {
      await controller.processStereoFrame(frame, frame, i * 32)
    }

    expect(speechEnds).toEqual(['client'])
    expect(misfires).toEqual(['manager'])
  })

  it('applies updated VadConfig to newly initialized VAD instances', async () => {
    const capturedOptions: FrameProcessorOptions[] = []
    const controller = new DualSileroVadController({
      vadConfig: DEFAULT_VAD_CONFIG,
      frameSamples: 512,
      createProcessor: (_ch, opts) => {
        capturedOptions.push(opts)
        return createMockSileroProcessor([0.1], opts)
      }
    })

    await controller.init()
    expect(capturedOptions).toHaveLength(2)
    expect(capturedOptions[0].positiveSpeechThreshold).toBe(DEFAULT_VAD_CONFIG.positiveSpeechThreshold)

    await controller.updateConfig({
      ...DEFAULT_VAD_CONFIG,
      positiveSpeechThreshold: 0.75,
      redemptionMs: 256
    })

    expect(capturedOptions).toHaveLength(4)
    expect(capturedOptions[2].positiveSpeechThreshold).toBe(0.75)
    expect(capturedOptions[2].redemptionFrames).toBe(8)
  })

  it('serializes concurrent processChannelFrame calls so async inference does not drop samples', async () => {
    const processedChunks: number[] = []
    let releaseFirstInference: (() => void) | null = null

    const controller = new DualSileroVadController({
      vadConfig: DEFAULT_VAD_CONFIG,
      frameSamples: 512,
      createProcessor: (_ch, opts) => {
        let callIndex = 0
        const modelProcess = vi.fn(async (frame: Float32Array) => {
          processedChunks.push(frame[0])
          if (callIndex === 0) {
            callIndex++
            await new Promise<void>((resolve) => {
              releaseFirstInference = resolve
            })
          }
          return { isSpeech: 0.1, notSpeech: 0.9 }
        })
        return new FrameProcessor(modelProcess, vi.fn(), opts)
      }
    })

    await controller.init()

    const f1 = new Float32Array(512).fill(1)
    const f2 = new Float32Array(512).fill(2)
    const f3 = new Float32Array(512).fill(3)

    // Fire 3 frames concurrently without awaiting between them
    const p1 = controller.processChannelFrame('client', f1, 0)
    const p2 = controller.processChannelFrame('client', f2, 32)
    const p3 = controller.processChannelFrame('client', f3, 64)

    // Wait a microtask so f1 starts inference and blocks on releaseFirstInference
    await vi.waitFor(() => {
      expect(releaseFirstInference).not.toBeNull()
    })
    expect(processedChunks).toEqual([1])

    releaseFirstInference!()
    await Promise.all([p1, p2, p3])

    expect(processedChunks).toEqual([1, 2, 3])
  })

  it('eliminates race when updateConfig is called during in-flight init and disposes stale processors', async () => {
    const resolvers: Array<() => void> = []
    const disposedIds: string[] = []
    const createdRecords: Array<{ id: string; configThreshold: number }> = []
    let seq = 0

    const controller = new DualSileroVadController({
      vadConfig: { ...DEFAULT_VAD_CONFIG, positiveSpeechThreshold: 0.5 },
      frameSamples: 512,
      createProcessor: async (_ch, opts) => {
        const id = `proc-${++seq}-thr-${opts.positiveSpeechThreshold}`
        createdRecords.push({ id, configThreshold: opts.positiveSpeechThreshold })
        await new Promise<void>((resolve) => {
          resolvers.push(resolve)
        })
        const fp = createMockSileroProcessor([0.1], opts) as ReturnType<
          typeof createMockSileroProcessor
        > & { dispose?: () => void }
        fp.dispose = () => {
          disposedIds.push(id)
        }
        return fp
      }
    })

    // Start initial init (threshold 0.5)
    const initPromise = controller.init()
    await vi.waitFor(() => {
      expect(resolvers).toHaveLength(2)
    })

    // Before init resolves, fire two rapid updateConfig calls (0.65 then 0.85)
    const updateB = controller.updateConfig({
      ...DEFAULT_VAD_CONFIG,
      positiveSpeechThreshold: 0.65
    })
    const updateC = controller.updateConfig({
      ...DEFAULT_VAD_CONFIG,
      positiveSpeechThreshold: 0.85
    })

    // Finish initial 0.5 creation -> must be discarded & disposed, NOT installed!
    resolvers[0]()
    resolvers[1]()
    await initPromise

    // Wait for final 0.85 creation to start (intermediate 0.65 should be skipped!)
    await vi.waitFor(() => {
      expect(resolvers).toHaveLength(4)
    })

    resolvers[2]()
    resolvers[3]()
    await Promise.all([updateB, updateC])

    expect(controller.isInitialized()).toBe(true)
    // Only 0.5 (initial, already in-flight) and 0.85 (latest) were created; 0.65 was skipped
    expect(createdRecords.map((r) => r.configThreshold)).toEqual([0.5, 0.5, 0.85, 0.85])
    // Both stale 0.5 processors were disposed
    expect(disposedIds).toHaveLength(2)
    expect(disposedIds[0]).toContain('0.5')
    expect(disposedIds[1]).toContain('0.5')

    await controller.dispose()
    expect(disposedIds).toHaveLength(4)
  })

  it('filters long silence and short bursts < minSpeechMs from onSpeechAudio while streaming confirmed speech', async () => {
    const confirmed: Array<{ channel: SpeakerChannel; tStartMs: number }> = []
    const emittedAudio: Array<{ channel: SpeakerChannel; sample0: number }> = []
    const ended: SpeakerChannel[] = []

    const config: VadConfig = {
      ...DEFAULT_VAD_CONFIG,
      positiveSpeechThreshold: 0.6,
      negativeSpeechThreshold: 0.3,
      redemptionMs: 64, // 2 frames @ 512 samples
      minSpeechMs: 96, // 3 frames
      preSpeechPadMs: 32 // 1 frame
    }

    // Client: 3 silence frames, then 3 speech frames (>= minSpeechMs), then 2 silence frames -> speech_end
    const clientProbs = [0.05, 0.05, 0.05, 0.9, 0.9, 0.9, 0.1, 0.1]
    // Manager: 3 silence frames, then 1 short spike (< minSpeechMs), then 4 silence frames -> misfire!
    const managerProbs = [0.05, 0.05, 0.05, 0.9, 0.1, 0.1, 0.1, 0.1]

    const controller = new DualSileroVadController({
      vadConfig: config,
      frameSamples: 512,
      createProcessor: (channel, opts) =>
        createMockSileroProcessor(channel === 'client' ? clientProbs : managerProbs, opts),
      onSpeechConfirmed: (channel, tStartMs) => confirmed.push({ channel, tStartMs }),
      onSpeechAudio: (channel, audio) => emittedAudio.push({ channel, sample0: audio[0] }),
      onSpeechEnd: (channel) => ended.push(channel)
    })

    await controller.init()

    for (let i = 0; i < 8; i++) {
      const f = new Float32Array(512).fill(i + 1)
      await controller.processStereoFrame(f, f, i * 32)
    }

    // Manager had only a short burst < minSpeechMs + silence: ZERO audio or speech events emitted!
    expect(confirmed).toEqual([{ channel: 'client', tStartMs: 96 }])
    expect(ended).toEqual(['client'])
    expect(emittedAudio.filter((a) => a.channel === 'manager')).toHaveLength(0)

    // Client: long initial silence frames 1 & 2 dropped; frame 3 (preSpeechPad=1) + speech frames 4,5,6 + redemption 7,8 emitted!
    expect(emittedAudio.filter((a) => a.channel === 'client').map((a) => a.sample0)).toEqual([
      3, 4, 5, 6, 7, 8
    ])
  })

  it('flushes active speech segment at EOF when flush() is called', async () => {
    const ended: SpeakerChannel[] = []
    const config: VadConfig = {
      ...DEFAULT_VAD_CONFIG,
      positiveSpeechThreshold: 0.6,
      negativeSpeechThreshold: 0.3,
      redemptionMs: 128,
      minSpeechMs: 64,
      preSpeechPadMs: 32
    }

    const controller = new DualSileroVadController({
      vadConfig: config,
      frameSamples: 512,
      createProcessor: (channel, opts) =>
        createMockSileroProcessor(
          channel === 'client' ? [0.9, 0.9, 0.9] : [0.05, 0.05, 0.05],
          opts
        ),
      onSpeechEnd: (channel) => ended.push(channel)
    })

    await controller.init()
    const frame = new Float32Array(512).fill(0.2)
    await controller.processStereoFrame(frame, frame, 0)
    await controller.processStereoFrame(frame, frame, 32)
    await controller.processStereoFrame(frame, frame, 64)

    expect(ended).toEqual([])
    await controller.flush(96)
    expect(ended).toEqual(['client'])
  })
})
