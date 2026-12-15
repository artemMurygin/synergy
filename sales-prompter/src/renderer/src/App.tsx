import { useCallback, useEffect, useRef, useState } from 'react'
import type { SpeakerChannel, WindowMode } from '@shared/contracts'
import {
  float32ToPcm16,
  useDualSileroVad,
  useStereoPlayer,
  type StereoAudioFrame
} from './features/audio-player'
import { useConfigStore } from './features/prompter-config'
import {
  PlaybackEndDrainController,
  extractPlaybackDrainSnapshot,
  usePrompterStore
} from './features/live-prompter'
import { OverlayView } from './pages/OverlayView'
import { StudioView } from './pages/StudioView'

export function App() {
  const [mode, setMode] = useState<WindowMode>('studio')

  const config = useConfigStore((s) => s.config)
  const isSavingConfig = useConfigStore((s) => s.isSaving)
  const configError = useConfigStore((s) => s.error)
  const loadConfig = useConfigStore((s) => s.loadConfig)
  const saveConfig = useConfigStore((s) => s.saveConfig)
  const updateConfig = useConfigStore((s) => s.updateConfig)
  const updateVadConfig = useConfigStore((s) => s.updateVadConfig)

  const sessionStatus = usePrompterStore((s) => s.status)
  const turns = usePrompterStore((s) => s.turns)
  const currentStage = usePrompterStore((s) => s.currentStage)
  const suggestionText = usePrompterStore((s) => s.suggestionText)
  const isStreamingSuggestion = usePrompterStore((s) => s.isStreamingSuggestion)
  const metrics = usePrompterStore((s) => s.metrics)
  const lastError = usePrompterStore((s) => s.lastError)
  const subscribePrompter = usePrompterStore((s) => s.subscribe)
  const startSession = usePrompterStore((s) => s.startSession)
  const stopSession = usePrompterStore((s) => s.stopSession)

  useEffect(() => {
    void loadConfig().catch(() => {})
    const unsubPrompter = subscribePrompter()

    const windowApi = window.api?.window
    if (windowApi) {
      void windowApi.getMode().then((initialMode) => setMode(initialMode)).catch(() => {})
    }
    const unsubMode = windowApi?.onModeChanged((nextMode) => setMode(nextMode))

    return () => {
      unsubPrompter()
      unsubMode?.()
    }
  }, [loadConfig, subscribePrompter])

  const pushVadEvent = useCallback(
    (
      channel: SpeakerChannel,
      vadEvent: 'speech_start' | 'speech_end',
      t0Ms: number,
      t1Ms?: number
    ) => {
      if (usePrompterStore.getState().status !== 'running') return
      window.api?.prompter.pushAudio({
        channel,
        pcm16: new Uint8Array(0),
        vadEvent,
        t0Ms,
        ...(t1Ms !== undefined ? { t1Ms } : {})
      })
    },
    []
  )

  const vad = useDualSileroVad({
    vadConfig: config.vadConfig,
    onSpeechConfirmed: (channel, tStartMs) => {
      pushVadEvent(channel, 'speech_start', tStartMs)
    },
    onSpeechAudio: (channel, audio) => {
      if (usePrompterStore.getState().status !== 'running') return
      window.api?.prompter.pushAudio({
        channel,
        pcm16: float32ToPcm16(audio)
      })
    },
    onSpeechEnd: (channel, payload) => {
      pushVadEvent(channel, 'speech_end', payload.t0SilenceStartMs, payload.t1VadEndMs)
    }
  })

  const vadFlushRef = useRef(vad.flush)
  vadFlushRef.current = vad.flush
  const stopSessionRef = useRef(stopSession)
  stopSessionRef.current = stopSession

  const playbackDrainRef = useRef<PlaybackEndDrainController | null>(null)
  const getPlaybackDrain = useCallback(() => {
    if (!playbackDrainRef.current) {
      playbackDrainRef.current = new PlaybackEndDrainController({
        flushVad: () => vadFlushRef.current(Date.now()),
        getSnapshot: () => extractPlaybackDrainSnapshot(usePrompterStore.getState()),
        subscribeSnapshot: (listener) => usePrompterStore.subscribe(listener),
        stopSession: () => stopSessionRef.current()
      })
    }
    return playbackDrainRef.current
  }, [])

  useEffect(() => {
    const drain = getPlaybackDrain()
    return () => {
      drain.cancel()
    }
  }, [getPlaybackDrain])

  const handleStereoFrame = useCallback(
    (frame: StereoAudioFrame) => {
      if (usePrompterStore.getState().status !== 'running') return
      void vad.processStereoFrame(frame.client, frame.manager, Date.now())
    },
    [vad]
  )

  const handlePlaybackEnded = useCallback(() => {
    if (usePrompterStore.getState().status === 'running') {
      void getPlaybackDrain().onPlaybackEnded()
    }
  }, [getPlaybackDrain])

  const player = useStereoPlayer({
    swapChannels: config.swapChannels,
    onFrame: handleStereoFrame,
    onEnded: handlePlaybackEnded
  })

  const handlePlay = useCallback(async () => {
    getPlaybackDrain().cancel()
    try {
      if (usePrompterStore.getState().status !== 'running') {
        await startSession(config)
      }
      await player.play()
    } catch {
      // Session start errors are surfaced via usePrompterStore.lastError
    }
  }, [config, getPlaybackDrain, player, startSession])

  const handleSeek = useCallback(
    (timeSec: number) => {
      getPlaybackDrain().cancel()
      player.seek(timeSec)
    },
    [getPlaybackDrain, player]
  )

  const handleFileSelect = useCallback(
    async (file: File) => {
      getPlaybackDrain().cancel()
      if (usePrompterStore.getState().status !== 'idle') {
        await stopSession().catch(() => {})
      }
      vad.reset()
      await player.loadFile(file)
    },
    [getPlaybackDrain, player, stopSession, vad]
  )

  const handleToggleSwap = useCallback(() => {
    updateConfig({ swapChannels: !config.swapChannels })
  }, [config.swapChannels, updateConfig])

  const handleSwitchMode = useCallback(async (target: WindowMode) => {
    setMode(target)
    if (window.api?.window) {
      const confirmed = await window.api.window.setMode(target)
      setMode(confirmed)
    }
  }, [])

  if (mode === 'overlay') {
    return (
      <OverlayView
        currentStage={currentStage}
        turns={turns}
        suggestionText={suggestionText}
        isStreamingSuggestion={isStreamingSuggestion}
        metrics={metrics}
        objections={config.objections}
        sessionStatus={sessionStatus}
        currentTimeSec={player.currentTimeSec}
        durationSec={player.durationSec}
        onSwitchToStudio={() => void handleSwitchMode('studio')}
      />
    )
  }

  return (
    <StudioView
      config={config}
      isSavingConfig={isSavingConfig}
      configError={configError}
      onUpdateConfig={(partial) => updateConfig(partial)}
      onUpdateVadConfig={(partial) => updateVadConfig(partial)}
      onSaveConfig={() => saveConfig()}
      player={{
        fileName: player.fileName,
        isPlaying: player.isPlaying,
        isLoading: player.isLoading,
        durationSec: player.durationSec,
        currentTimeSec: player.currentTimeSec,
        isMono: player.isMono,
        warning: player.warning,
        levels: player.levels,
        swapChannels: player.swapChannels,
        onFileSelect: handleFileSelect,
        onPlay: handlePlay,
        onPause: player.pause,
        onSeek: handleSeek,
        onToggleSwap: handleToggleSwap
      }}
      vadReady={vad.isReady}
      vadError={vad.error}
      sessionStatus={sessionStatus}
      turns={turns}
      currentStage={currentStage}
      metrics={metrics}
      lastError={lastError}
      onSwitchToOverlay={() => void handleSwitchMode('overlay')}
    />
  )
}

export default App
