export {
  DEFAULT_FRAME_DURATION_MS,
  StereoPlayerEngine,
  TARGET_SAMPLE_RATE,
  computeRmsLevel,
  float32ToPcm16,
  resampleLinear,
  routeStereoChannels,
  useStereoPlayer,
  type LoadedAudioInfo,
  type StereoAudioFrame,
  type StereoPlayerEngineOptions,
  type StereoPlayerState,
  type UseStereoPlayerOptions
} from './model/useStereoPlayer'

export {
  DEFAULT_VAD_CONFIG_DEBOUNCE_MS,
  DEFAULT_VAD_FRAME_SAMPLES,
  DualSileroVadController,
  VAD_SAMPLE_RATE,
  buildFrameProcessorOptions,
  msToVadFrames,
  useDualSileroVad,
  type CreateVadProcessorFn,
  type DualSileroVadOptions,
  type UseDualSileroVadOptions,
  type VadProcessor,
  type VadSpeechEndPayload
} from './model/useDualSileroVad'

export {
  StereoPlayerControls,
  formatPlaybackTime,
  type StereoPlayerControlsProps
} from './ui/StereoPlayerControls'
