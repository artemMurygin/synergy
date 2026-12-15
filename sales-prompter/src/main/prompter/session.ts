import { randomUUID } from 'crypto'
import type { LatencyMetric, PrompterConfig, SpeakerChannel } from '../../shared/contracts'
import type { DialogTurn } from '../llm/openrouter-client'
import type { UtteranceTimestamps, UtteranceTurn } from './types'

export interface PrompterSessionOptions {
  sessionId?: string
  now?: () => number
}

interface PendingChannelTiming {
  startedAtMs?: number
  t0SilenceStartMs?: number
  t1VadEndMs?: number
}

/**
 * Aggregate root managing active call session state:
 * speaker turns sorted by `startedAtMs`, current funnel stage, and `T0..T4` latency metrics.
 */
export class PrompterSession {
  readonly sessionId: string
  readonly startedAtMs: number

  private readonly now: () => number
  private config: PrompterConfig
  private currentStage: string
  private turns: UtteranceTurn[] = []
  private metrics: LatencyMetric[] = []
  private readonly activeTurnIds: Record<SpeakerChannel, string | null> = {
    client: null,
    manager: null
  }
  private readonly lastFinalizedTurnIds: Record<SpeakerChannel, string | null> = {
    client: null,
    manager: null
  }
  private readonly refinableTurnIds: Record<SpeakerChannel, string | null> = {
    client: null,
    manager: null
  }
  private readonly pendingTimings: Record<SpeakerChannel, PendingChannelTiming> = {
    client: {},
    manager: {}
  }

  constructor(config: PrompterConfig, options: PrompterSessionOptions = {}) {
    this.now = options.now ?? (() => Date.now())
    this.sessionId = options.sessionId ?? randomUUID()
    this.startedAtMs = this.now()
    this.config = config
    this.currentStage = config.funnelStages[0]?.name ?? ''
  }

  getConfig(): PrompterConfig {
    return this.config
  }

  updateConfig(config: PrompterConfig): void {
    this.config = config
    if (!this.currentStage && config.funnelStages[0]) {
      this.currentStage = config.funnelStages[0].name
    }
  }

  getCurrentStage(): string {
    return this.currentStage
  }

  setCurrentStage(stage: string): void {
    if (stage.trim()) {
      this.currentStage = stage.trim()
    }
  }

  markVadSpeechStart(channel: SpeakerChannel, startedAtMs: number = this.now()): void {
    this.lastFinalizedTurnIds[channel] = null
    const activeTurn = this.findActiveTurn(channel)
    if (activeTurn) {
      return
    }
    this.pendingTimings[channel].startedAtMs ??= startedAtMs
  }

  markVadSpeechEnd(
    channel: SpeakerChannel,
    t0SilenceStartMs: number = this.now(),
    t1VadEndMs: number = this.now()
  ): void {
    const safeT1VadEndMs = Math.max(t0SilenceStartMs, t1VadEndMs)
    const activeTurn = this.findActiveTurn(channel)
    if (activeTurn) {
      activeTurn.timestamps.t0SilenceStartMs = t0SilenceStartMs
      activeTurn.timestamps.t1VadEndMs = safeT1VadEndMs
      return
    }

    const lateFinalId = this.lastFinalizedTurnIds[channel]
    if (lateFinalId) {
      this.lastFinalizedTurnIds[channel] = null
      const lateTurn = this.turns.find((turn) => turn.id === lateFinalId)
      if (lateTurn) {
        lateTurn.timestamps.t0SilenceStartMs = t0SilenceStartMs
        lateTurn.timestamps.t1VadEndMs = safeT1VadEndMs
        return
      }
    }

    this.pendingTimings[channel].t0SilenceStartMs = t0SilenceStartMs
    this.pendingTimings[channel].t1VadEndMs = safeT1VadEndMs
  }

  upsertTranscript(
    speaker: SpeakerChannel,
    text: string,
    isFinal: boolean,
    nowMs: number = this.now()
  ): UtteranceTurn {
    const existing = this.findActiveTurn(speaker)
    if (existing) {
      existing.text = text
      existing.isFinal = isFinal
      if (isFinal) {
        existing.timestamps.t2SttFinalMs ??= nowMs
        this.activeTurnIds[speaker] = null
        this.refinableTurnIds[speaker] = existing.id
        this.lastFinalizedTurnIds[speaker] =
          existing.timestamps.t0SilenceStartMs === undefined &&
          existing.timestamps.t1VadEndMs === undefined
            ? existing.id
            : null
      }
      this.sortTurns()
      return this.cloneTurn(existing)
    }

    const pending = this.pendingTimings[speaker]
    const timestamps: UtteranceTimestamps = {}
    if (pending.t0SilenceStartMs !== undefined) {
      timestamps.t0SilenceStartMs = pending.t0SilenceStartMs
    }
    if (pending.t1VadEndMs !== undefined) {
      timestamps.t1VadEndMs = pending.t1VadEndMs
    }
    if (isFinal) {
      timestamps.t2SttFinalMs = nowMs
    }

    const turn: UtteranceTurn = {
      id: randomUUID(),
      speaker,
      text,
      isFinal,
      startedAtMs: pending.startedAtMs ?? nowMs,
      timestamps
    }

    this.pendingTimings[speaker] = {}
    this.turns.push(turn)
    this.activeTurnIds[speaker] = isFinal ? null : turn.id
    this.refinableTurnIds[speaker] = isFinal ? turn.id : null
    if (isFinal) {
      this.lastFinalizedTurnIds[speaker] =
        turn.timestamps.t0SilenceStartMs === undefined &&
        turn.timestamps.t1VadEndMs === undefined
          ? turn.id
          : null
    }
    this.sortTurns()
    return this.cloneTurn(turn)
  }

  /** Updates the text of the most recent finalized turn when Yandex sends `final_refinement`. */
  refineFinalTranscript(speaker: SpeakerChannel, text: string): UtteranceTurn | null {
    const turnId = this.refinableTurnIds[speaker]
    this.refinableTurnIds[speaker] = null
    if (!turnId) return null

    const turn = this.turns.find((item) => item.id === turnId)
    if (!turn) return null

    turn.text = text
    return this.cloneTurn(turn)
  }

  markLlmFirstToken(turnId: string, t3Ms: number = this.now()): void {
    const turn = this.turns.find((item) => item.id === turnId)
    if (!turn) return
    turn.timestamps.t3LlmFirstTokenMs ??= t3Ms
  }

  completeLlmMetric(turnId: string, t4Ms: number = this.now()): LatencyMetric | null {
    const turn = this.turns.find((item) => item.id === turnId)
    if (!turn) return null

    turn.timestamps.t4LlmDoneMs = t4Ms

    const t2 = turn.timestamps.t2SttFinalMs ?? t4Ms
    const t1 = turn.timestamps.t1VadEndMs ?? t2
    const t0 = turn.timestamps.t0SilenceStartMs ?? t1
    const t3 = turn.timestamps.t3LlmFirstTokenMs ?? t4Ms

    const metric: LatencyMetric = {
      turnId: turn.id,
      t0SilenceStartMs: Math.max(0, t0),
      t1VadEndMs: Math.max(0, t1),
      t2SttFinalMs: Math.max(0, t2),
      t3LlmFirstTokenMs: Math.max(0, t3),
      t4LlmDoneMs: Math.max(0, t4Ms)
    }

    this.metrics.push(metric)
    return { ...metric }
  }

  getTurns(): UtteranceTurn[] {
    return this.turns.map((turn) => this.cloneTurn(turn))
  }

  getDialogTurns(options: { finalOnly?: boolean } = {}): DialogTurn[] {
    const filtered = options.finalOnly ? this.turns.filter((turn) => turn.isFinal) : this.turns
    return filtered.map((turn) => ({
      speaker: turn.speaker,
      text: turn.text,
      startedAtMs: turn.startedAtMs,
      isFinal: turn.isFinal
    }))
  }

  getMetrics(): LatencyMetric[] {
    return this.metrics.map((metric) => ({ ...metric }))
  }

  private findActiveTurn(speaker: SpeakerChannel): UtteranceTurn | undefined {
    const activeId = this.activeTurnIds[speaker]
    if (!activeId) return undefined
    return this.turns.find((turn) => turn.id === activeId && !turn.isFinal)
  }

  private sortTurns(): void {
    this.turns.sort((a, b) => a.startedAtMs - b.startedAtMs)
  }

  private cloneTurn(turn: UtteranceTurn): UtteranceTurn {
    return {
      ...turn,
      timestamps: { ...turn.timestamps }
    }
  }
}
