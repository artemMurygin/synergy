import { create } from 'zustand'
import type {
  LatencyMetric,
  PrompterConfig,
  PrompterEvent,
  SpeakerChannel
} from '@shared/contracts'

export interface PrompterTranscriptTurn {
  turnId: string
  speaker: SpeakerChannel
  text: string
  isFinal: boolean
  startedAtMs: number
}

export interface PrompterErrorInfo {
  code: string
  message: string
  recoverable?: boolean
}

export interface PrompterBridgeApi {
  start: (config: PrompterConfig) => Promise<void>
  stop: () => Promise<void>
  onEvent: (listener: (event: PrompterEvent) => void) => () => void
}

function getDefaultPrompterApi(): PrompterBridgeApi | undefined {
  return (globalThis as unknown as { window?: { api?: { prompter?: PrompterBridgeApi } } }).window
    ?.api?.prompter
}

export type PrompterSessionStatus = 'idle' | 'running' | 'error'

export interface PrompterStoreState {
  status: PrompterSessionStatus
  turns: PrompterTranscriptTurn[]
  currentStage: string
  stageReason: string | null
  suggestionText: string
  activeSuggestionTurnId: string | null
  isStreamingSuggestion: boolean
  metrics: LatencyMetric[]
  lastError: PrompterErrorInfo | null

  subscribe: (api?: PrompterBridgeApi) => () => void
  handleEvent: (event: PrompterEvent) => void
  startSession: (config: PrompterConfig, api?: PrompterBridgeApi) => Promise<void>
  stopSession: (api?: PrompterBridgeApi) => Promise<void>
  reset: () => void
}

const INITIAL_STATE = {
  status: 'idle' as PrompterSessionStatus,
  turns: [] as PrompterTranscriptTurn[],
  currentStage: '',
  stageReason: null as string | null,
  suggestionText: '',
  activeSuggestionTurnId: null as string | null,
  isStreamingSuggestion: false,
  metrics: [] as LatencyMetric[],
  lastError: null as PrompterErrorInfo | null
}

function upsertSortedTurn(
  turns: PrompterTranscriptTurn[],
  incoming: PrompterTranscriptTurn
): PrompterTranscriptTurn[] {
  const existingIndex = turns.findIndex((t) => t.turnId === incoming.turnId)
  const next =
    existingIndex >= 0
      ? turns.map((t, idx) => (idx === existingIndex ? incoming : t))
      : [...turns, incoming]

  return next.sort((a, b) => a.startedAtMs - b.startedAtMs)
}

export const usePrompterStore = create<PrompterStoreState>((set, get) => {
  let latestSessionOpId = 0

  return {
    ...INITIAL_STATE,

    subscribe: (api = getDefaultPrompterApi()) => {
      if (!api) {
        return () => {}
      }
      return api.onEvent((event) => {
        get().handleEvent(event)
      })
    },

    handleEvent: (event) => {
      switch (event.type) {
        case 'transcript': {
          set((state) => ({
            turns: upsertSortedTurn(state.turns, {
              turnId: event.turnId,
              speaker: event.speaker,
              text: event.text,
              isFinal: event.isFinal,
              startedAtMs: event.startedAtMs
            })
          }))
          break
        }

        case 'suggestion_delta': {
          set((state) => {
            const isNewTurn = state.activeSuggestionTurnId !== event.turnId
            if (isNewTurn && !event.delta.trim()) {
              return {
                activeSuggestionTurnId: event.turnId,
                isStreamingSuggestion: true
              }
            }
            return {
              activeSuggestionTurnId: event.turnId,
              isStreamingSuggestion: true,
              suggestionText: isNewTurn ? event.delta : state.suggestionText + event.delta
            }
          })
          break
        }

        case 'suggestion_done': {
          set((state) => ({
            activeSuggestionTurnId: event.turnId,
            isStreamingSuggestion: false,
            suggestionText: event.fullText.trim() ? event.fullText : state.suggestionText
          }))
          break
        }

        case 'stage_updated': {
          set({
            currentStage: event.stage,
            stageReason: event.reason ?? null
          })
          break
        }

        case 'latency_metric': {
          set((state) => ({
            metrics: [...state.metrics, event.metric]
          }))
          break
        }

        case 'error': {
          set((state) => ({
            lastError: {
              code: event.code,
              message: event.message,
              recoverable: event.recoverable
            },
            status: event.recoverable === false ? 'error' : state.status,
            isStreamingSuggestion:
              event.code === 'LLM_STREAM_ERROR' || event.recoverable === false
                ? false
                : state.isStreamingSuggestion
          }))
          break
        }
      }
    },

    startSession: async (config, api = getDefaultPrompterApi()) => {
      const opId = ++latestSessionOpId
      set({
        ...INITIAL_STATE,
        status: 'idle'
      })

      if (!api) {
        if (opId === latestSessionOpId) {
          set({ status: 'running' })
        }
        return
      }

      try {
        await api.start(config)
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err)
        if (opId === latestSessionOpId) {
          set({
            status: 'error',
            isStreamingSuggestion: false,
            lastError: {
              code: 'SESSION_START_ERROR',
              message,
              recoverable: false
            }
          })
        }
        throw err
      }

      if (opId !== latestSessionOpId) {
        await api.stop().catch(() => {})
        return
      }

      set({ status: 'running' })
    },

    stopSession: async (api = getDefaultPrompterApi()) => {
      const opId = ++latestSessionOpId
      try {
        if (api) {
          await api.stop()
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err)
        if (opId === latestSessionOpId) {
          set({
            status: 'error',
            isStreamingSuggestion: false,
            lastError: {
              code: 'SESSION_STOP_ERROR',
              message,
              recoverable: true
            }
          })
        }
        throw err
      }

      if (opId === latestSessionOpId) {
        set({
          status: 'idle',
          isStreamingSuggestion: false
        })
      }
    },

    reset: () => {
      latestSessionOpId += 1
      set({ ...INITIAL_STATE })
    }
  }
})
