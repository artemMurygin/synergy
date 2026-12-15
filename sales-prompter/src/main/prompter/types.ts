import type { LatencyMetric, PrompterConfig, SpeakerChannel } from '../../shared/contracts'

export interface UtteranceTimestamps {
  t0SilenceStartMs?: number
  t1VadEndMs?: number
  t2SttFinalMs?: number
  t3LlmFirstTokenMs?: number
  t4LlmDoneMs?: number
}

export interface UtteranceTurn {
  id: string
  speaker: SpeakerChannel
  text: string
  isFinal: boolean
  startedAtMs: number
  timestamps: UtteranceTimestamps
}

export interface PrompterSessionState {
  sessionId: string
  config: PrompterConfig
  turns: UtteranceTurn[]
  metrics: LatencyMetric[]
  currentStage: string
  startedAtMs: number
}
