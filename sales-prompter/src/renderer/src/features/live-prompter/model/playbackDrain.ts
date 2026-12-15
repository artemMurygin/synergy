import type { PrompterSessionStatus, PrompterStoreState } from './usePrompterStore'

export const DEFAULT_POST_PLAYBACK_SETTLE_MS = 1500
export const DEFAULT_POST_SUGGESTION_SETTLE_MS = 300
export const DEFAULT_MAX_DRAIN_WAIT_MS = 15000

export interface PlaybackDrainSnapshot {
  status: PrompterSessionStatus
  isStreamingSuggestion: boolean
  hasPendingTranscript: boolean
  metricsCount: number
  turnsCount: number
}

export interface PlaybackEndDrainOptions {
  flushVad: () => Promise<void>
  getSnapshot: () => PlaybackDrainSnapshot
  subscribeSnapshot: (listener: () => void) => () => void
  stopSession: () => Promise<void>
  settleDelayMs?: number
  postSuggestionDelayMs?: number
  maxDrainWaitMs?: number
}

export function extractPlaybackDrainSnapshot(state: PrompterStoreState): PlaybackDrainSnapshot {
  return {
    status: state.status,
    isStreamingSuggestion: state.isStreamingSuggestion,
    hasPendingTranscript: state.turns.some((turn) => !turn.isFinal),
    metricsCount: state.metrics.length,
    turnsCount: state.turns.length
  }
}

/**
 * Coordinates graceful session shutdown after audio playback ends:
 * flushes VAD, keeps the session open while STT finalization or LLM streaming is in progress,
 * and allows a settle buffer so the final client utterance finishes generating its suggestion.
 */
export class PlaybackEndDrainController {
  private readonly flushVad: () => Promise<void>
  private readonly getSnapshot: () => PlaybackDrainSnapshot
  private readonly subscribeSnapshot: (listener: () => void) => () => void
  private readonly stopSession: () => Promise<void>
  private readonly settleDelayMs: number
  private readonly postSuggestionDelayMs: number
  private readonly maxDrainWaitMs: number

  private playbackEnded = false
  private drainEpoch = 0
  private sawSuggestionInDrain = false
  private initialMetricsCount = 0
  private settleTimer: ReturnType<typeof setTimeout> | null = null
  private maxTimer: ReturnType<typeof setTimeout> | null = null
  private unsubscribe: (() => void) | null = null

  constructor(options: PlaybackEndDrainOptions) {
    this.flushVad = options.flushVad
    this.getSnapshot = options.getSnapshot
    this.subscribeSnapshot = options.subscribeSnapshot
    this.stopSession = options.stopSession
    this.settleDelayMs = options.settleDelayMs ?? DEFAULT_POST_PLAYBACK_SETTLE_MS
    this.postSuggestionDelayMs = options.postSuggestionDelayMs ?? DEFAULT_POST_SUGGESTION_SETTLE_MS
    this.maxDrainWaitMs = options.maxDrainWaitMs ?? DEFAULT_MAX_DRAIN_WAIT_MS
  }

  isPlaybackEnded(): boolean {
    return this.playbackEnded
  }

  async onPlaybackEnded(): Promise<void> {
    this.cancel()

    const initial = this.getSnapshot()
    if (initial.status !== 'running') {
      return
    }

    this.playbackEnded = true
    this.sawSuggestionInDrain = initial.isStreamingSuggestion
    this.initialMetricsCount = initial.metricsCount
    const epoch = this.drainEpoch

    try {
      await this.flushVad()
    } catch {
      // Proceed to drain monitoring even if VAD flush fails
    }

    if (!this.playbackEnded || epoch !== this.drainEpoch) {
      return
    }

    const afterFlush = this.getSnapshot()
    if (afterFlush.status !== 'running') {
      this.cleanup()
      return
    }

    if (afterFlush.isStreamingSuggestion) {
      this.sawSuggestionInDrain = true
    }

    this.maxTimer = setTimeout(() => {
      void this.finishDrain(epoch)
    }, this.maxDrainWaitMs)

    this.unsubscribe = this.subscribeSnapshot(() => {
      this.evaluate(epoch)
    })

    this.evaluate(epoch)
  }

  cancel(): void {
    this.drainEpoch += 1
    this.cleanup()
  }

  private evaluate(epoch: number): void {
    if (!this.playbackEnded || epoch !== this.drainEpoch) {
      return
    }

    const snap = this.getSnapshot()
    if (snap.status !== 'running') {
      this.cleanup()
      return
    }

    if (snap.isStreamingSuggestion) {
      this.sawSuggestionInDrain = true
    }

    if (snap.isStreamingSuggestion || snap.hasPendingTranscript) {
      this.clearSettleTimer()
      return
    }

    const suggestionCompleted =
      this.sawSuggestionInDrain || snap.metricsCount > this.initialMetricsCount
    const delay = suggestionCompleted ? this.postSuggestionDelayMs : this.settleDelayMs

    this.clearSettleTimer()
    this.settleTimer = setTimeout(() => {
      void this.finishDrain(epoch)
    }, delay)
  }

  private async finishDrain(epoch: number): Promise<void> {
    if (!this.playbackEnded || epoch !== this.drainEpoch) {
      return
    }
    const shouldStop = this.getSnapshot().status === 'running'
    this.cleanup()
    if (shouldStop) {
      await this.stopSession()
    }
  }

  private clearSettleTimer(): void {
    if (this.settleTimer !== null) {
      clearTimeout(this.settleTimer)
      this.settleTimer = null
    }
  }

  private cleanup(): void {
    this.playbackEnded = false
    this.sawSuggestionInDrain = false
    this.clearSettleTimer()
    if (this.maxTimer !== null) {
      clearTimeout(this.maxTimer)
      this.maxTimer = null
    }
    if (this.unsubscribe) {
      this.unsubscribe()
      this.unsubscribe = null
    }
  }
}
