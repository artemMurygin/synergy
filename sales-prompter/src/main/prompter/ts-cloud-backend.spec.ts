import { EventEmitter } from 'events'
import { describe, expect, it, vi } from 'vitest'
import { PrompterConfigSchema, type PrompterEvent, type SpeakerChannel } from '../../shared/contracts'
import type { DetectStageParams, StreamSuggestionParams } from '../llm/openrouter-client'
import { TsCloudPrompterBackend, type SttStreamPort } from './ts-cloud-backend'

class FakeSttStream extends EventEmitter implements SttStreamPort {
  started = false
  stopped = false
  chunks: Uint8Array[] = []
  pauseMarks = 0

  start(): void {
    this.started = true
  }

  writeChunk(pcm16: Uint8Array): void {
    this.chunks.push(pcm16)
  }

  markPause(): void {
    this.pauseMarks += 1
  }

  async stop(): Promise<void> {
    this.stopped = true
  }
}

describe('TsCloudPrompterBackend', () => {
  const config = PrompterConfigSchema.parse({
    openRouterApiKey: 'or-key',
    yandexApiKey: 'ya-key',
    yandexFolderId: 'folder-1'
  })

  function createHarness() {
    let time = 1000
    const streams: Record<SpeakerChannel, FakeSttStream> = {
      client: new FakeSttStream(),
      manager: new FakeSttStream()
    }

    const streamSuggestionMock = vi.fn<
      (params: StreamSuggestionParams) => AsyncIterable<string>
    >()
    const detectStageMock = vi.fn<(params: DetectStageParams) => Promise<string>>()

    const backend = new TsCloudPrompterBackend({
      sttFactory: (channel) => streams[channel],
      llmClient: {
        streamSuggestion: streamSuggestionMock,
        detectStage: detectStageMock
      },
      now: () => time
    })

    const events: PrompterEvent[] = []
    backend.onEvent((event) => events.push(event))

    return {
      backend,
      streams,
      events,
      streamSuggestionMock,
      detectStageMock,
      setTime: (t: number) => {
        time = t
      }
    }
  }

  it('routes L/R audio chunks and VAD events to client and manager STT streams', async () => {
    const { backend, streams } = createHarness()
    await backend.start(config)

    expect(streams.client.started).toBe(true)
    expect(streams.manager.started).toBe(true)

    const clientPcm = new Uint8Array([1, 2, 3, 4])
    const managerPcm = new Uint8Array([5, 6])

    backend.pushAudioChunk('client', clientPcm, 'speech_start')
    backend.pushAudioChunk('client', clientPcm, 'speech_end', 1500)
    backend.pushAudioChunk('manager', managerPcm)

    expect(streams.client.chunks).toEqual([clientPcm, clientPcm])
    expect(streams.client.pauseMarks).toBe(1)
    expect(streams.manager.chunks).toEqual([managerPcm])
    expect(streams.manager.pauseMarks).toBe(0)

    await backend.stop()
    expect(streams.client.stopped).toBe(true)
    expect(streams.manager.stopped).toBe(true)
  })

  it('streams reactive suggestion and emits LatencyMetric on client final transcript', async () => {
    const { backend, streams, events, streamSuggestionMock, setTime } = createHarness()

    streamSuggestionMock.mockImplementation(async function* () {
      setTime(2000)
      yield 'Уточните '
      setTime(2300)
      yield 'бюджет клиента'
    })

    await backend.start(config)

    setTime(1000)
    backend.pushAudioChunk('client', new Uint8Array([1, 2]), 'speech_start')
    setTime(1400)
    backend.pushAudioChunk('client', new Uint8Array([3, 4]), 'speech_end', 1100)

    setTime(1650)
    streams.client.emit('final', { text: 'Дорого для нас', isFinal: true })

    await vi.waitFor(() => {
      expect(events.some((e) => e.type === 'latency_metric')).toBe(true)
    })

    expect(events).toEqual([
      {
        type: 'transcript',
        turnId: expect.any(String),
        speaker: 'client',
        text: 'Дорого для нас',
        isFinal: true,
        startedAtMs: 1000
      },
      {
        type: 'suggestion_delta',
        turnId: expect.any(String),
        delta: 'Уточните '
      },
      {
        type: 'suggestion_delta',
        turnId: expect.any(String),
        delta: 'бюджет клиента'
      },
      {
        type: 'suggestion_done',
        turnId: expect.any(String),
        fullText: 'Уточните бюджет клиента'
      },
      {
        type: 'latency_metric',
        metric: {
          turnId: expect.any(String),
          t0SilenceStartMs: 1100,
          t1VadEndMs: 1400,
          t2SttFinalMs: 1650,
          t3LlmFirstTokenMs: 2000,
          t4LlmDoneMs: 2300
        }
      }
    ])

    await backend.stop()
  })

  it('aborts stale suggestion stream when client starts speaking again', async () => {
    const { backend, streams, events, streamSuggestionMock, setTime } = createHarness()

    let abortedFirst = false
    let callCount = 0

    streamSuggestionMock.mockImplementation(async function* ({ signal }) {
      callCount += 1
      if (callCount === 1) {
        yield 'Старая '
        await new Promise<void>((_, reject) => {
          signal?.addEventListener('abort', () => {
            abortedFirst = true
            reject(new DOMException('Aborted', 'AbortError'))
          })
        })
      } else {
        yield 'Новая подсказка'
      }
    })

    await backend.start(config)

    setTime(1000)
    streams.client.emit('final', { text: 'Первая реплика', isFinal: true })

    await vi.waitFor(() => {
      expect(events.some((e) => e.type === 'suggestion_delta' && e.delta === 'Старая ')).toBe(
        true
      )
    })

    // Client starts speaking again -> aborts the first suggestion stream
    setTime(1500)
    backend.pushAudioChunk('client', new Uint8Array([1]), 'speech_start')

    await vi.waitFor(() => {
      expect(abortedFirst).toBe(true)
    })

    // First stream must NOT emit suggestion_done or error
    expect(events.some((e) => e.type === 'suggestion_done')).toBe(false)
    expect(events.some((e) => e.type === 'error')).toBe(false)

    setTime(1800)
    streams.client.emit('final', { text: 'Вторая реплика', isFinal: true })

    await vi.waitFor(() => {
      expect(
        events.some((e) => e.type === 'suggestion_done' && e.fullText === 'Новая подсказка')
      ).toBe(true)
    })

    await backend.stop()
  })

  it('triggers background funnel stage detection after a pair of turns without blocking suggestions', async () => {
    const { backend, streams, events, streamSuggestionMock, detectStageMock } = createHarness()

    streamSuggestionMock.mockImplementation(async function* () {
      yield 'Подсказка'
    })
    detectStageMock.mockResolvedValue('Отработка возражений')

    await backend.start(config)

    streams.manager.emit('final', { text: 'Стоимость 50 тысяч', isFinal: true })
    expect(detectStageMock).not.toHaveBeenCalled()

    streams.client.emit('final', { text: 'Это слишком дорого', isFinal: true })

    await vi.waitFor(() => {
      expect(
        events.some((e) => e.type === 'stage_updated' && e.stage === 'Отработка возражений')
      ).toBe(true)
    })

    expect(detectStageMock).toHaveBeenCalledTimes(1)
    await backend.stop()
  })

  it('ignores out-of-timebase t0Ms (e.g. media offset) instead of corrupting T0..T4 metrics', async () => {
    const { backend, streams, events, streamSuggestionMock, setTime } = createHarness()

    streamSuggestionMock.mockImplementation(async function* () {
      setTime(1_700_000_002_000)
      yield 'Ответ'
    })

    setTime(1_700_000_001_000)
    await backend.start(config)

    setTime(1_700_000_001_400)
    // Pass a media-relative t0Ms (120 ms) while backend clock is epoch ms
    backend.pushAudioChunk('client', new Uint8Array([1, 2]), 'speech_end', 120)

    setTime(1_700_000_001_650)
    streams.client.emit('final', { text: 'Тест', isFinal: true })

    await vi.waitFor(() => {
      expect(events.some((e) => e.type === 'latency_metric')).toBe(true)
    })

    const metricEvent = events.find((e) => e.type === 'latency_metric')
    expect(metricEvent).toEqual({
      type: 'latency_metric',
      metric: {
        turnId: expect.any(String),
        t0SilenceStartMs: 1_700_000_001_400,
        t1VadEndMs: 1_700_000_001_400,
        t2SttFinalMs: 1_700_000_001_650,
        t3LlmFirstTokenMs: 1_700_000_002_000,
        t4LlmDoneMs: 1_700_000_002_000
      }
    })

    await backend.stop()
  })

  it('deduplicates final and final_refinement without duplicating turns, restarting LLM, or double-counting stage check', async () => {
    const { backend, streams, events, streamSuggestionMock, detectStageMock, setTime } =
      createHarness()

    streamSuggestionMock.mockImplementation(async function* () {
      setTime(1500)
      yield 'Подсказка'
    })

    await backend.start(config)

    setTime(1000)
    streams.client.emit('final', { text: 'дорого для нас', isFinal: true })
    streams.client.emit('final_refinement', {
      text: 'Дорого для нас.',
      isFinal: true,
      isRefinement: true
    })

    await vi.waitFor(() => {
      expect(events.some((e) => e.type === 'suggestion_done')).toBe(true)
    })

    const transcriptEvents = events.filter((e) => e.type === 'transcript')
    expect(transcriptEvents).toHaveLength(2)
    expect(transcriptEvents[0].turnId).toBe(transcriptEvents[1].turnId)
    expect(transcriptEvents[1]).toMatchObject({
      type: 'transcript',
      speaker: 'client',
      text: 'Дорого для нас.',
      isFinal: true
    })

    expect(streamSuggestionMock).toHaveBeenCalledTimes(1)
    expect(detectStageMock).not.toHaveBeenCalled()

    await backend.stop()
  })

  it('uses provided t0Ms and t1Ms for speech_start and speech_end telemetry when within session timebase', async () => {
    const { backend, streams, events, streamSuggestionMock, setTime } = createHarness()

    streamSuggestionMock.mockImplementation(async function* () {
      setTime(2000)
      yield 'Подсказка'
    })

    setTime(1000)
    await backend.start(config)

    // speech_start detected at 1050ms, IPC arrives at 1120ms -> startedAtMs must be 1050
    setTime(1120)
    backend.pushAudioChunk('client', new Uint8Array([1, 2]), 'speech_start', 1050)

    // speech_end has t0=1200ms and t1=1550ms, IPC arrives later at 1600ms -> T0=1200, T1=1550
    setTime(1600)
    backend.pushAudioChunk('client', new Uint8Array([3, 4]), 'speech_end', 1200, 1550)

    setTime(1750)
    streams.client.emit('final', { text: 'Дорого', isFinal: true })

    await vi.waitFor(() => {
      expect(events.some((e) => e.type === 'latency_metric')).toBe(true)
    })

    expect(events.find((e) => e.type === 'transcript')).toMatchObject({
      startedAtMs: 1050
    })
    expect(events.find((e) => e.type === 'latency_metric')).toEqual({
      type: 'latency_metric',
      metric: {
        turnId: expect.any(String),
        t0SilenceStartMs: 1200,
        t1VadEndMs: 1550,
        t2SttFinalMs: 1750,
        t3LlmFirstTokenMs: 2000,
        t4LlmDoneMs: 2000
      }
    })

    await backend.stop()
  })
})
