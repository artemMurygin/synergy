import type { EventEmitter } from 'events'
import type {
  PrompterConfig,
  PrompterEvent,
  SpeakerChannel,
  VadEvent
} from '../../shared/contracts'
import { OpenRouterClient } from '../llm/openrouter-client'
import { YandexSttStream, type YandexTranscriptEvent } from '../stt/yandex-grpc-stream'
import type { PrompterBackend, PrompterEventListener } from './backend-port'
import { PrompterSession } from './session'

export interface SttStreamPort extends EventEmitter {
  start(): void
  writeChunk(pcm16: Uint8Array): void
  markPause(): void
  stop(): Promise<void>
}

export type SttStreamFactory = (channel: SpeakerChannel, config: PrompterConfig) => SttStreamPort

export interface TsCloudPrompterBackendOptions {
  sttFactory?: SttStreamFactory
  llmClient?: Pick<OpenRouterClient, 'streamSuggestion' | 'detectStage'>
  now?: () => number
}

function isAbortError(err: unknown): boolean {
  return err instanceof Error && err.name === 'AbortError'
}

function formatErrorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

/**
 * TypeScript cloud orchestrator implementing `PrompterBackend`:
 * routes L/R audio to dual `YandexSttStream` instances, runs reactive streaming suggestions
 * on client final transcripts (aborting stale streams on new speech), and updates funnel stage asynchronously.
 */
export class TsCloudPrompterBackend implements PrompterBackend {
  private readonly sttFactory: SttStreamFactory
  private readonly llmClient: Pick<OpenRouterClient, 'streamSuggestion' | 'detectStage'>
  private readonly now: () => number
  private readonly listeners = new Set<PrompterEventListener>()

  private session: PrompterSession | null = null
  private streams: Record<SpeakerChannel, SttStreamPort> | null = null
  private suggestionAbortController: AbortController | null = null
  private stageAbortController: AbortController | null = null
  private finalTurnsSinceStageCheck = 0

  constructor(options: TsCloudPrompterBackendOptions = {}) {
    this.sttFactory =
      options.sttFactory ??
      ((_channel, config) =>
        new YandexSttStream({
          apiKey: config.yandexApiKey,
          folderId: config.yandexFolderId || undefined
        }))
    this.llmClient = options.llmClient ?? new OpenRouterClient()
    this.now = options.now ?? (() => Date.now())
  }

  async start(config: PrompterConfig): Promise<void> {
    if (this.session) {
      await this.stop()
    }

    this.session = new PrompterSession(config, { now: this.now })
    this.finalTurnsSinceStageCheck = 0

    try {
      const clientStream = this.sttFactory('client', config)
      const managerStream = this.sttFactory('manager', config)

      this.attachStreamListeners('client', clientStream)
      this.attachStreamListeners('manager', managerStream)

      this.streams = {
        client: clientStream,
        manager: managerStream
      }

      clientStream.start()
      managerStream.start()
    } catch (err) {
      await this.stop()
      throw err
    }
  }

  async stop(): Promise<void> {
    this.abortSuggestionStream()
    this.abortStageDetection()

    const currentStreams = this.streams
    this.streams = null
    this.session = null
    this.finalTurnsSinceStageCheck = 0

    if (currentStreams) {
      await Promise.all([currentStreams.client.stop(), currentStreams.manager.stop()])
    }
  }

  pushAudioChunk(
    channel: SpeakerChannel,
    pcm16: Uint8Array,
    vadEvent?: VadEvent,
    t0Ms?: number,
    t1Ms?: number
  ): void {
    if (!this.session || !this.streams) return

    const stream = this.streams[channel]
    const nowMs = this.now()

    if (vadEvent === 'speech_start') {
      const resolvedStartMs = this.resolveTimestamp(t0Ms, nowMs)
      this.session.markVadSpeechStart(channel, resolvedStartMs)
      if (channel === 'client') {
        this.abortSuggestionStream()
      }
    } else if (vadEvent === 'speech_end') {
      const resolvedT0Ms = this.resolveTimestamp(t0Ms, nowMs)
      const resolvedT1Ms = Math.max(resolvedT0Ms, this.resolveTimestamp(t1Ms, nowMs))
      this.session.markVadSpeechEnd(channel, resolvedT0Ms, resolvedT1Ms)
      stream.markPause()
    }

    if (pcm16.byteLength > 0) {
      stream.writeChunk(pcm16)
    }
  }

  private resolveTimestamp(candidateMs: number | undefined, fallbackNowMs: number): number {
    if (
      this.session &&
      candidateMs !== undefined &&
      Number.isFinite(candidateMs) &&
      candidateMs >= this.session.startedAtMs &&
      candidateMs <= fallbackNowMs
    ) {
      return candidateMs
    }
    return fallbackNowMs
  }

  updateConfig(config: PrompterConfig): void {
    this.session?.updateConfig(config)
  }

  onEvent(listener: PrompterEventListener): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  private attachStreamListeners(channel: SpeakerChannel, stream: SttStreamPort): void {
    const handleTranscript = (payload: YandexTranscriptEvent) => {
      if (this.streams?.[channel] !== stream) return
      this.handleSttTranscript(channel, payload)
    }

    stream.on('partial', handleTranscript)
    stream.on('final', handleTranscript)
    stream.on('final_refinement', handleTranscript)
    stream.on('error', (err: unknown) => {
      if (this.streams?.[channel] !== stream) return
      this.emit({
        type: 'error',
        code: `STT_${channel.toUpperCase()}_ERROR`,
        message: formatErrorMessage(err),
        recoverable: true
      })
    })
  }

  private handleSttTranscript(channel: SpeakerChannel, payload: YandexTranscriptEvent): void {
    if (!this.session) return
    const text = payload.text.trim()
    if (!text) return

    if (payload.isRefinement) {
      const refinedTurn = this.session.refineFinalTranscript(channel, text)
      if (refinedTurn) {
        this.emit({
          type: 'transcript',
          turnId: refinedTurn.id,
          speaker: refinedTurn.speaker,
          text: refinedTurn.text,
          isFinal: refinedTurn.isFinal,
          startedAtMs: refinedTurn.startedAtMs
        })
        return
      }
    }

    const turn = this.session.upsertTranscript(channel, text, payload.isFinal, this.now())
    this.emit({
      type: 'transcript',
      turnId: turn.id,
      speaker: turn.speaker,
      text: turn.text,
      isFinal: turn.isFinal,
      startedAtMs: turn.startedAtMs
    })

    if (!payload.isFinal) return

    if (channel === 'client') {
      void this.runReactiveSuggestion(turn.id)
    }

    this.finalTurnsSinceStageCheck += 1
    if (this.finalTurnsSinceStageCheck >= 2) {
      this.finalTurnsSinceStageCheck = 0
      void this.runBackgroundStageDetection()
    }
  }

  private async runReactiveSuggestion(turnId: string): Promise<void> {
    const session = this.session
    if (!session) return
    const config = session.getConfig()
    if (!config.openRouterApiKey) return

    this.abortSuggestionStream()
    const controller = new AbortController()
    this.suggestionAbortController = controller

    let fullText = ''
    try {
      const stream = this.llmClient.streamSuggestion({
        config,
        turns: session.getDialogTurns({ finalOnly: true }),
        currentStage: session.getCurrentStage() || undefined,
        signal: controller.signal
      })

      for await (const delta of stream) {
        if (controller.signal.aborted || this.session !== session) {
          return
        }
        if (!fullText) {
          session.markLlmFirstToken(turnId, this.now())
        }
        fullText += delta
        this.emit({
          type: 'suggestion_delta',
          turnId,
          delta
        })
      }

      if (controller.signal.aborted || this.session !== session || !fullText.trim()) {
        return
      }

      this.emit({
        type: 'suggestion_done',
        turnId,
        fullText
      })

      const metric = session.completeLlmMetric(turnId, this.now())
      if (metric) {
        this.emit({
          type: 'latency_metric',
          metric
        })
      }
    } catch (err) {
      if (controller.signal.aborted || isAbortError(err) || this.session !== session) {
        return
      }
      this.emit({
        type: 'error',
        code: 'LLM_STREAM_ERROR',
        message: formatErrorMessage(err),
        recoverable: true
      })
    } finally {
      if (this.suggestionAbortController === controller) {
        this.suggestionAbortController = null
      }
    }
  }

  private async runBackgroundStageDetection(): Promise<void> {
    const session = this.session
    if (!session) return
    const config = session.getConfig()
    if (!config.openRouterApiKey || config.funnelStages.length === 0) return

    this.abortStageDetection()
    const controller = new AbortController()
    this.stageAbortController = controller

    try {
      const detected = await this.llmClient.detectStage({
        config,
        turns: session.getDialogTurns({ finalOnly: true }),
        signal: controller.signal
      })

      if (controller.signal.aborted || this.session !== session || !detected) {
        return
      }

      if (detected !== session.getCurrentStage()) {
        session.setCurrentStage(detected)
        this.emit({
          type: 'stage_updated',
          stage: detected
        })
      }
    } catch (err) {
      if (controller.signal.aborted || isAbortError(err) || this.session !== session) {
        return
      }
      this.emit({
        type: 'error',
        code: 'LLM_STAGE_ERROR',
        message: formatErrorMessage(err),
        recoverable: true
      })
    } finally {
      if (this.stageAbortController === controller) {
        this.stageAbortController = null
      }
    }
  }

  private abortSuggestionStream(): void {
    if (this.suggestionAbortController) {
      this.suggestionAbortController.abort()
      this.suggestionAbortController = null
    }
  }

  private abortStageDetection(): void {
    if (this.stageAbortController) {
      this.stageAbortController.abort()
      this.stageAbortController = null
    }
  }

  private emit(event: PrompterEvent): void {
    for (const listener of this.listeners) {
      listener(event)
    }
  }
}
