// @vitest-environment jsdom
import { StrictMode, act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { FrameProcessor, type FrameProcessorOptions } from '@ricky0123/vad-web'
import { DEFAULT_VAD_CONFIG, type VadConfig } from '@shared/contracts'
import { useDualSileroVad } from './useDualSileroVad'

describe('useDualSileroVad hook debounce & StrictMode lifecycle', () => {
  afterEach(() => {
    vi.useRealTimers()
    delete (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT
  })

  it('debounces rapid vadConfig updates after mount and cleans up processors on unmount', async () => {
    vi.useFakeTimers()
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

    const createdThresholds: number[] = []
    const disposedCount = { value: 0 }

    const createProcessor = vi.fn((_ch: 'client' | 'manager', opts: FrameProcessorOptions) => {
      createdThresholds.push(opts.positiveSpeechThreshold)
      const fp = new FrameProcessor(
        vi.fn(async () => ({ isSpeech: 0.1, notSpeech: 0.9 })),
        vi.fn(),
        opts
      ) as FrameProcessor & { dispose?: () => void }
      fp.dispose = () => {
        disposedCount.value += 1
      }
      return fp
    })

    function Harness({ vadConfig }: { vadConfig: VadConfig }) {
      useDualSileroVad({
        vadConfig,
        frameSamples: 512,
        configUpdateDebounceMs: 150,
        createProcessor
      })
      return null
    }

    const container = document.createElement('div')
    const root = createRoot(container)

    await act(async () => {
      root.render(
        <StrictMode>
          <Harness vadConfig={DEFAULT_VAD_CONFIG} />
        </StrictMode>
      )
    })

    // Let StrictMode mount settle
    await act(async () => {
      await Promise.resolve()
    })

    const countAfterMount = createdThresholds.length
    expect(countAfterMount).toBeGreaterThanOrEqual(2)

    // Rapid slider changes within 150ms must debounce to only the latest config
    for (const threshold of [0.6, 0.7, 0.8]) {
      await act(async () => {
        root.render(
          <StrictMode>
            <Harness
              vadConfig={{ ...DEFAULT_VAD_CONFIG, positiveSpeechThreshold: threshold }}
            />
          </StrictMode>
        )
      })
    }

    // Before debounce expires, no new processors created for intermediate slider ticks
    expect(createdThresholds.length).toBe(countAfterMount)

    await act(async () => {
      vi.advanceTimersByTime(150)
      await Promise.resolve()
    })

    // Only 1 update (2 processors: client + manager) with final threshold 0.8
    expect(createdThresholds.slice(countAfterMount)).toEqual([0.8, 0.8])

    await act(async () => {
      root.unmount()
    })
    expect(disposedCount.value).toBe(createdThresholds.length)
  })
})
