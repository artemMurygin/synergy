import type { PrompterConfig, PrompterEvent, SpeakerChannel, VadEvent } from '../../shared/contracts'

export type PrompterEventListener = (event: PrompterEvent) => void

/**
 * Unified backend port isolating audio ingestion, streaming STT, and LLM suggestion generation
 * from Electron IPC and UI components.
 */
export interface PrompterBackend {
  start(config: PrompterConfig): Promise<void>
  stop(): Promise<void>
  pushAudioChunk(
    channel: SpeakerChannel,
    pcm16: Uint8Array,
    vadEvent?: VadEvent,
    t0Ms?: number,
    t1Ms?: number
  ): void
  updateConfig(config: PrompterConfig): void
  onEvent(listener: PrompterEventListener): () => void
}
