import { EventEmitter } from 'events'
import { describe, expect, it, vi } from 'vitest'
import {
  YandexSttStream,
  decodeStreamingResponse,
  encodeAudioChunkRequest,
  encodeSessionOptionsRequest,
  encodeSilenceChunkRequest,
  type GrpcBidiStream
} from './yandex-grpc-stream'

class FakeGrpcStream extends EventEmitter implements GrpcBidiStream {
  public written: Uint8Array[] = []
  public ended = false
  public destroyed = false

  write(chunk: Uint8Array): boolean {
    this.written.push(chunk)
    return true
  }

  end(): void {
    this.ended = true
    this.emit('end')
  }

  destroy(): void {
    this.destroyed = true
  }
}

function encodeVarint(value: number): number[] {
  const bytes: number[] = []
  let v = value >>> 0
  while (v >= 0x80) {
    bytes.push((v & 0x7f) | 0x80)
    v >>>= 7
  }
  bytes.push(v)
  return bytes
}

function encodeLengthDelimited(fieldNumber: number, payload: Uint8Array): Uint8Array {
  const tag = encodeVarint((fieldNumber << 3) | 2)
  const len = encodeVarint(payload.length)
  const out = new Uint8Array(tag.length + len.length + payload.length)
  out.set(tag, 0)
  out.set(len, tag.length)
  out.set(payload, tag.length + len.length)
  return out
}

function makeStreamingResponse(
  kind: 'partial' | 'final' | 'final_refinement',
  text: string
): Uint8Array {
  const textBytes = new TextEncoder().encode(text)
  const alternative = encodeLengthDelimited(2, textBytes) // Alternative.text = 2
  const altUpdate = encodeLengthDelimited(1, alternative) // AlternativeUpdate.alternatives = 1
  if (kind === 'final_refinement') {
    const refinement = encodeLengthDelimited(2, altUpdate) // FinalRefinement.normalized_text = 2
    return encodeLengthDelimited(7, refinement) // StreamingResponse.final_refinement = 7
  }
  const fieldNum = kind === 'partial' ? 4 : 5 // StreamingResponse.partial = 4, final = 5
  return encodeLengthDelimited(fieldNum, altUpdate)
}

describe('YandexSttStream', () => {
  it('opens gRPC RecognizeStreaming and sends LINEAR16_PCM 16 kHz session options on start', () => {
    const streams: FakeGrpcStream[] = []
    const stt = new YandexSttStream({
      apiKey: 'test-api-key',
      folderId: 'test-folder',
      streamFactory: () => {
        const s = new FakeGrpcStream()
        streams.push(s)
        return s
      }
    })

    stt.start()

    expect(streams).toHaveLength(1)
    expect(streams[0].written).toHaveLength(1)
    // First frame must match encoded session options for LINEAR16_PCM 16000 Hz
    const expectedOptions = encodeSessionOptionsRequest({
      sampleRateHertz: 16000,
      languageCode: 'ru-RU',
      model: 'general'
    })
    expect(streams[0].written[0]).toEqual(expectedOptions)
  })

  it('sends PCM chunks and emits partial and final transcripts', () => {
    const streams: FakeGrpcStream[] = []
    const stt = new YandexSttStream({
      apiKey: 'test-api-key',
      streamFactory: () => {
        const s = new FakeGrpcStream()
        streams.push(s)
        return s
      }
    })

    const partials: string[] = []
    const finals: string[] = []
    stt.on('partial', (evt) => partials.push(evt.text))
    stt.on('final', (evt) => finals.push(evt.text))

    stt.start()

    const pcm = new Uint8Array([1, 2, 3, 4])
    stt.writeChunk(pcm)
    expect(streams[0].written).toHaveLength(2)
    expect(streams[0].written[1]).toEqual(encodeAudioChunkRequest(pcm))

    streams[0].emit('data', makeStreamingResponse('partial', 'Здравствуйте'))
    streams[0].emit('data', makeStreamingResponse('final', 'Здравствуйте, чем помочь?'))

    expect(partials).toEqual(['Здравствуйте'])
    expect(finals).toEqual(['Здравствуйте, чем помочь?'])
  })

  it('sends silence_chunk on markPause to finalize the current utterance', () => {
    const streams: FakeGrpcStream[] = []
    const stt = new YandexSttStream({
      apiKey: 'test-api-key',
      streamFactory: () => {
        const s = new FakeGrpcStream()
        streams.push(s)
        return s
      }
    })

    stt.start()
    stt.writeChunk(new Uint8Array([1, 2, 3, 4]))
    stt.markPause()

    expect(streams[0].written[2]).toEqual(encodeSilenceChunkRequest(2000))
  })

  it('decodes real Yandex SpeechKit v3 StreamingResponse with session_uuid, audio_cursors and partial at field 4', () => {
    const realHex =
      '0a300a2365396366313436382d37616433376633352d62386438636630302d62643036623036351209756e646566696e6564120608c00c18c00c18ea094a013022570a520a120a0ad0bad0b0d0bad0b0d18f10e00818bb0a0a1a0a12d0bfd180d0bed0b3d180d0b0d0bcd0bcd0b010e40a18bf0c121dd0bad0b0d0bad0b0d18f20d0bfd180d0bed0b3d180d0b0d0bcd0bcd0b020c00c120130'
    const decoded = decodeStreamingResponse(new Uint8Array(Buffer.from(realHex, 'hex')))
    expect(decoded).toEqual({
      type: 'partial',
      text: 'какая программа'
    })
  })

  it('decodes protobuf StreamingResponse partial and final messages', () => {
    const partialRes = decodeStreamingResponse(makeStreamingResponse('partial', 'привет'))
    expect(partialRes).toEqual({ type: 'partial', text: 'привет' })

    const finalRes = decodeStreamingResponse(makeStreamingResponse('final', 'привет мир'))
    expect(finalRes).toEqual({ type: 'final', text: 'привет мир' })

    const refinementRes = decodeStreamingResponse(
      makeStreamingResponse('final_refinement', 'Привет, мир!')
    )
    expect(refinementRes).toEqual({ type: 'final_refinement', text: 'Привет, мир!' })
  })

  it('emits final_refinement with isRefinement=true separately from final', () => {
    const streams: FakeGrpcStream[] = []
    const stt = new YandexSttStream({
      apiKey: 'test-api-key',
      streamFactory: () => {
        const s = new FakeGrpcStream()
        streams.push(s)
        return s
      }
    })

    const finals: unknown[] = []
    const refinements: unknown[] = []
    stt.on('final', (evt) => finals.push(evt))
    stt.on('final_refinement', (evt) => refinements.push(evt))

    stt.start()
    streams[0].emit('data', makeStreamingResponse('final', 'привет мир'))
    streams[0].emit('data', makeStreamingResponse('final_refinement', 'Привет, мир!'))

    expect(finals).toEqual([{ text: 'привет мир', isFinal: true }])
    expect(refinements).toEqual([{ text: 'Привет, мир!', isFinal: true, isRefinement: true }])
  })

  it('seamlessly reopens stream on pause when approaching 10 MB limit', () => {
    const streams: FakeGrpcStream[] = []
    const stt = new YandexSttStream({
      apiKey: 'test-api-key',
      maxSessionBytes: 100, // soft threshold for test
      hardMaxSessionBytes: 200,
      streamFactory: () => {
        const s = new FakeGrpcStream()
        streams.push(s)
        return s
      }
    })

    const reopenedSpy = vi.fn()
    stt.on('reopened', reopenedSpy)

    stt.start()
    expect(streams).toHaveLength(1)

    // Write 120 bytes -> exceeds soft limit 100, should NOT reopen until pause
    stt.writeChunk(new Uint8Array(120))
    expect(streams).toHaveLength(1)
    expect(streams[0].ended).toBe(false)

    // VAD pause triggers seamless reopen
    stt.markPause()
    expect(streams).toHaveLength(2)
    expect(streams[0].ended).toBe(true)
    expect(reopenedSpy).toHaveBeenCalledTimes(1)

    // Subsequent chunks go to the new stream without loss
    const nextChunk = new Uint8Array([9, 8, 7])
    stt.writeChunk(nextChunk)
    expect(streams[1].written).toHaveLength(2) // session_options + chunk
    expect(streams[1].written[1]).toEqual(encodeAudioChunkRequest(nextChunk))
  })

  it('seamlessly reopens stream on pause when approaching 5 min duration limit', () => {
    let currentTime = 1_000
    const streams: FakeGrpcStream[] = []
    const stt = new YandexSttStream({
      apiKey: 'test-api-key',
      maxSessionDurationMs: 270_000, // 4.5 min
      hardMaxSessionDurationMs: 295_000,
      now: () => currentTime,
      streamFactory: () => {
        const s = new FakeGrpcStream()
        streams.push(s)
        return s
      }
    })

    stt.start()
    expect(streams).toHaveLength(1)

    // Advance time past 4.5 minutes
    currentTime += 275_000
    stt.writeChunk(new Uint8Array([1, 2]))
    expect(streams).toHaveLength(1)

    stt.markPause()
    expect(streams).toHaveLength(2)
    expect(streams[0].ended).toBe(true)
  })

  it('force-reopens stream when hard byte or duration limit is reached even without pause', () => {
    const streams: FakeGrpcStream[] = []
    const stt = new YandexSttStream({
      apiKey: 'test-api-key',
      maxSessionBytes: 100,
      hardMaxSessionBytes: 150,
      streamFactory: () => {
        const s = new FakeGrpcStream()
        streams.push(s)
        return s
      }
    })

    stt.start()
    stt.writeChunk(new Uint8Array(160))

    expect(streams).toHaveLength(2)
    expect(streams[0].ended).toBe(true)
    // Chunk itself is sent to the new stream
    expect(streams[1].written).toHaveLength(2)
  })

  it('closes active stream and client cleanly on stop', async () => {
    const streams: FakeGrpcStream[] = []
    const stt = new YandexSttStream({
      apiKey: 'test-api-key',
      streamFactory: () => {
        const s = new FakeGrpcStream()
        streams.push(s)
        return s
      }
    })

    stt.start()
    await stt.stop()

    expect(streams[0].ended).toBe(true)
  })

  it('recovers by opening a fresh stream after active stream error or unexpected server end, and ignores stale drained stream errors', () => {
    const streams: FakeGrpcStream[] = []
    const stt = new YandexSttStream({
      apiKey: 'test-api-key',
      maxSessionBytes: 100,
      hardMaxSessionBytes: 200,
      streamFactory: () => {
        const s = new FakeGrpcStream()
        streams.push(s)
        return s
      }
    })

    const errors: Error[] = []
    stt.on('error', (err: Error) => errors.push(err))

    stt.start()
    // Reopen stream[0] -> stream[1]
    stt.writeChunk(new Uint8Array(120))
    stt.markPause()
    expect(streams).toHaveLength(2)

    // Drained stream[0] emitting CANCELLED error after reopen must be ignored
    streams[0].emit('error', new Error('1 CANCELLED: drained'))
    expect(errors).toHaveLength(0)

    // Active stream[1] emitting an error forwards error and clears activeStream so next write reopens stream[2]
    streams[1].emit('error', new Error('14 UNAVAILABLE'))
    expect(errors).toHaveLength(1)
    expect(errors[0].message).toContain('UNAVAILABLE')

    stt.writeChunk(new Uint8Array([1, 2, 3]))
    expect(streams).toHaveLength(3)

    // Unexpected server-initiated end on stream[2] also allows seamless reopen on next chunk
    streams[2].emit('end')
    stt.writeChunk(new Uint8Array([4, 5, 6]))
    expect(streams).toHaveLength(4)
  })
})
