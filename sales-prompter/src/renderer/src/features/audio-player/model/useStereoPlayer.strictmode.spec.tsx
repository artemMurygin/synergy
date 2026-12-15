// @vitest-environment jsdom
import { StrictMode, act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useStereoPlayer } from './useStereoPlayer'

function createFakeAudioContext() {
  const sampleRate = 16000
  const left = new Float32Array(800).fill(0.25)
  const right = new Float32Array(800).fill(-0.25)
  const decodedBuffer = {
    numberOfChannels: 2,
    sampleRate,
    length: 800,
    duration: 0.05,
    getChannelData: (ch: number) => (ch === 0 ? left : right),
    copyFromChannel: () => {},
    copyToChannel: () => {}
  } as unknown as AudioBuffer

  const sourceNode = {
    buffer: null as AudioBuffer | null,
    onended: null as (() => void) | null,
    connect: vi.fn(),
    disconnect: vi.fn(),
    start: vi.fn(),
    stop: vi.fn()
  }

  const ctx = {
    sampleRate,
    currentTime: 0,
    state: 'running' as AudioContextState,
    destination: {} as AudioDestinationNode,
    decodeAudioData: vi.fn(async () => decodedBuffer),
    createBufferSource: vi.fn(() => sourceNode),
    resume: vi.fn(async () => {}),
    suspend: vi.fn(async () => {}),
    close: vi.fn(async () => {})
  }

  return { ctx: ctx as unknown as AudioContext, rawCtx: ctx, sourceNode }
}

describe('useStereoPlayer under React StrictMode', () => {
  afterEach(() => {
    delete (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT
  })

  it('recreates StereoPlayerEngine after StrictMode mount/unmount/remount so controls remain usable', async () => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

    const createdContexts: Array<ReturnType<typeof createFakeAudioContext>> = []
    let latestPlayer: ReturnType<typeof useStereoPlayer> | null = null

    function Harness() {
      const player = useStereoPlayer({
        createAudioContext: () => {
          const fake = createFakeAudioContext()
          createdContexts.push(fake)
          return fake.ctx
        }
      })
      latestPlayer = player
      return null
    }

    const container = document.createElement('div')
    const root = createRoot(container)

    await act(async () => {
      root.render(
        <StrictMode>
          <Harness />
        </StrictMode>
      )
    })

    const fakeFile = {
      name: 'strictmode-call.wav',
      arrayBuffer: async () => new ArrayBuffer(16)
    } as unknown as File

    // Before the fix, engineRef.current was null after StrictMode simulated unmount, causing TypeError here
    await act(async () => {
      await latestPlayer!.loadFile(fakeFile)
    })

    expect(latestPlayer!.fileName).toBe('strictmode-call.wav')
    expect(latestPlayer!.durationSec).toBeCloseTo(0.05, 4)
    expect(createdContexts).toHaveLength(1)

    await act(async () => {
      await latestPlayer!.play()
    })
    expect(latestPlayer!.isPlaying).toBe(true)

    act(() => {
      latestPlayer!.pause()
    })
    expect(latestPlayer!.isPlaying).toBe(false)

    // Real unmount must dispose the active AudioContext
    act(() => {
      root.unmount()
    })
    expect(createdContexts[0].rawCtx.close).toHaveBeenCalledTimes(1)
  })
})
