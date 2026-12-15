import { EventEmitter } from 'events'
import * as grpc from '@grpc/grpc-js'

export interface GrpcBidiStream extends EventEmitter {
  write(chunk: Uint8Array): boolean
  end(): void
  destroy?(error?: Error): void
}

export interface YandexTranscriptEvent {
  text: string
  isFinal: boolean
  isRefinement?: boolean
}

export interface YandexSttStreamOptions {
  apiKey: string
  folderId?: string
  sampleRateHertz?: number
  languageCode?: string
  model?: string
  endpoint?: string
  maxSessionDurationMs?: number
  hardMaxSessionDurationMs?: number
  maxSessionBytes?: number
  hardMaxSessionBytes?: number
  now?: () => number
  streamFactory?: () => GrpcBidiStream
}

export interface SessionOptionsParams {
  sampleRateHertz: number
  languageCode: string
  model: string
}

export type DecodedStreamingResponse =
  | { type: 'partial'; text: string }
  | { type: 'final'; text: string }
  | { type: 'final_refinement'; text: string }

const DEFAULT_ENDPOINT = 'stt.api.cloud.yandex.net:443'
const RECOGNIZE_STREAMING_PATH = '/speechkit.stt.v3.Recognizer/RecognizeStreaming'
const DEFAULT_SAMPLE_RATE = 16000
const DEFAULT_LANGUAGE_CODE = 'ru-RU'
const DEFAULT_MODEL = 'general'

// Provider hard limits are 5 min (300_000 ms) and 10 MB (10_485_760 bytes).
const DEFAULT_SOFT_MAX_DURATION_MS = 270_000
const DEFAULT_HARD_MAX_DURATION_MS = 295_000
const DEFAULT_SOFT_MAX_BYTES = 9 * 1024 * 1024
const DEFAULT_HARD_MAX_BYTES = Math.floor(9.8 * 1024 * 1024)

const textEncoder = new TextEncoder()
const textDecoder = new TextDecoder()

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

function concatBytes(chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((acc, c) => acc + c.length, 0)
  const out = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    out.set(chunk, offset)
    offset += chunk.length
  }
  return out
}

function fieldVarint(fieldNumber: number, value: number): Uint8Array {
  return new Uint8Array([...encodeVarint((fieldNumber << 3) | 0), ...encodeVarint(value)])
}

function fieldBytes(fieldNumber: number, payload: Uint8Array): Uint8Array {
  const header = new Uint8Array([
    ...encodeVarint((fieldNumber << 3) | 2),
    ...encodeVarint(payload.length)
  ])
  return concatBytes([header, payload])
}

function fieldString(fieldNumber: number, value: string): Uint8Array {
  return fieldBytes(fieldNumber, textEncoder.encode(value))
}

/** Encodes a Yandex SpeechKit v3 StreamingRequest with session_options for LINEAR16_PCM. */
export function encodeSessionOptionsRequest(params: SessionOptionsParams): Uint8Array {
  // RawAudio: audio_encoding = 1 (LINEAR16_PCM), sample_rate_hertz, audio_channel_count = 1
  const rawAudio = concatBytes([
    fieldVarint(1, 1),
    fieldVarint(2, params.sampleRateHertz),
    fieldVarint(3, 1)
  ])
  const audioFormat = fieldBytes(1, rawAudio)

  // LanguageRestrictionOptions: WHITELIST = 1, language_code = 2
  const langRestriction = concatBytes([
    fieldVarint(1, 1),
    fieldString(2, params.languageCode)
  ])

  // RecognitionModelOptions: model = 1, audio_format = 2, language_restriction = 4, audio_processing_type = 5 (REAL_TIME = 1)
  const recognitionModel = concatBytes([
    fieldString(1, params.model),
    fieldBytes(2, audioFormat),
    fieldBytes(4, langRestriction),
    fieldVarint(5, 1)
  ])

  const streamingOptions = fieldBytes(1, recognitionModel)
  return fieldBytes(1, streamingOptions)
}

/** Encodes a Yandex SpeechKit v3 StreamingRequest containing an AudioChunk. */
export function encodeAudioChunkRequest(pcm16: Uint8Array): Uint8Array {
  const audioChunk = fieldBytes(1, pcm16)
  return fieldBytes(2, audioChunk)
}

/** Encodes a Yandex SpeechKit v3 StreamingRequest containing a SilenceChunk (duration_ms). */
export function encodeSilenceChunkRequest(durationMs: number): Uint8Array {
  const silenceChunk = fieldVarint(1, Math.max(1, Math.round(durationMs)))
  return fieldBytes(3, silenceChunk)
}

function readVarint(buf: Uint8Array, offset: number): { value: number; nextOffset: number } {
  let result = 0
  let shift = 0
  let pos = offset
  while (pos < buf.length) {
    const byte = buf[pos++]
    result |= (byte & 0x7f) << shift
    if ((byte & 0x80) === 0) {
      return { value: result >>> 0, nextOffset: pos }
    }
    shift += 7
  }
  throw new Error('Truncated varint in protobuf payload')
}

function skipField(buf: Uint8Array, offset: number, wireType: number): number {
  switch (wireType) {
    case 0:
      return readVarint(buf, offset).nextOffset
    case 1:
      return offset + 8
    case 2: {
      const { value: len, nextOffset } = readVarint(buf, offset)
      return nextOffset + len
    }
    case 5:
      return offset + 4
    default:
      throw new Error(`Unsupported protobuf wire type: ${wireType}`)
  }
}

function decodeAlternativeText(altBytes: Uint8Array): string {
  let offset = 0
  while (offset < altBytes.length) {
    const tag = readVarint(altBytes, offset)
    offset = tag.nextOffset
    const fieldNumber = tag.value >>> 3
    const wireType = tag.value & 0x07

    if (fieldNumber === 2 && wireType === 2) {
      const len = readVarint(altBytes, offset)
      return textDecoder.decode(altBytes.subarray(len.nextOffset, len.nextOffset + len.value))
    }
    offset = skipField(altBytes, offset, wireType)
  }
  return ''
}

function decodeAlternativeUpdateText(updateBytes: Uint8Array): string {
  let offset = 0
  while (offset < updateBytes.length) {
    const tag = readVarint(updateBytes, offset)
    offset = tag.nextOffset
    const fieldNumber = tag.value >>> 3
    const wireType = tag.value & 0x07

    if (fieldNumber === 1 && wireType === 2) {
      const len = readVarint(updateBytes, offset)
      const text = decodeAlternativeText(
        updateBytes.subarray(len.nextOffset, len.nextOffset + len.value)
      )
      if (text) return text
      offset = len.nextOffset + len.value
      continue
    }
    offset = skipField(updateBytes, offset, wireType)
  }
  return ''
}

function decodeFinalRefinementText(refinementBytes: Uint8Array): string {
  let offset = 0
  while (offset < refinementBytes.length) {
    const tag = readVarint(refinementBytes, offset)
    offset = tag.nextOffset
    const fieldNumber = tag.value >>> 3
    const wireType = tag.value & 0x07

    if (fieldNumber === 2 && wireType === 2) {
      const len = readVarint(refinementBytes, offset)
      return decodeAlternativeUpdateText(
        refinementBytes.subarray(len.nextOffset, len.nextOffset + len.value)
      )
    }
    offset = skipField(refinementBytes, offset, wireType)
  }
  return ''
}

/** Decodes a Yandex SpeechKit v3 StreamingResponse protobuf message into partial/final text. */
export function decodeStreamingResponse(payload: Uint8Array): DecodedStreamingResponse | null {
  let offset = 0
  while (offset < payload.length) {
    const tag = readVarint(payload, offset)
    offset = tag.nextOffset
    const fieldNumber = tag.value >>> 3
    const wireType = tag.value & 0x07

    if (wireType !== 2) {
      offset = skipField(payload, offset, wireType)
      continue
    }

    const len = readVarint(payload, offset)
    const slice = payload.subarray(len.nextOffset, len.nextOffset + len.value)
    offset = len.nextOffset + len.value

    if (fieldNumber === 4) {
      const text = decodeAlternativeUpdateText(slice)
      if (text) return { type: 'partial', text }
    }
    if (fieldNumber === 5) {
      const text = decodeAlternativeUpdateText(slice)
      if (text) return { type: 'final', text }
    }
    if (fieldNumber === 7) {
      const refined = decodeFinalRefinementText(slice)
      if (refined) return { type: 'final_refinement', text: refined }
    }
  }
  return null
}

/**
 * Bidirectional gRPC client for Yandex SpeechKit v3 `RecognizeStreaming`.
 * Tracks session duration and byte volume, seamlessly reopening the stream near the 5 min / 10 MB limit.
 */
export class YandexSttStream extends EventEmitter {
  private readonly apiKey: string
  private readonly folderId?: string
  private readonly sampleRateHertz: number
  private readonly languageCode: string
  private readonly model: string
  private readonly endpoint: string
  private readonly maxSessionDurationMs: number
  private readonly hardMaxSessionDurationMs: number
  private readonly maxSessionBytes: number
  private readonly hardMaxSessionBytes: number
  private readonly now: () => number
  private readonly customStreamFactory?: () => GrpcBidiStream

  private grpcClient: grpc.Client | null = null
  private activeStream: GrpcBidiStream | null = null
  private readonly intentionallyClosedStreams = new WeakSet<GrpcBidiStream>()
  private sessionStartedAtMs = 0
  private bytesSent = 0
  private pendingReopen = false
  private stopped = false

  constructor(options: YandexSttStreamOptions) {
    super()
    this.apiKey = options.apiKey
    this.folderId = options.folderId
    this.sampleRateHertz = options.sampleRateHertz ?? DEFAULT_SAMPLE_RATE
    this.languageCode = options.languageCode ?? DEFAULT_LANGUAGE_CODE
    this.model = options.model ?? DEFAULT_MODEL
    this.endpoint = options.endpoint ?? DEFAULT_ENDPOINT
    this.maxSessionDurationMs = options.maxSessionDurationMs ?? DEFAULT_SOFT_MAX_DURATION_MS
    this.hardMaxSessionDurationMs =
      options.hardMaxSessionDurationMs ?? DEFAULT_HARD_MAX_DURATION_MS
    this.maxSessionBytes = options.maxSessionBytes ?? DEFAULT_SOFT_MAX_BYTES
    this.hardMaxSessionBytes = options.hardMaxSessionBytes ?? DEFAULT_HARD_MAX_BYTES
    this.now = options.now ?? (() => Date.now())
    this.customStreamFactory = options.streamFactory
  }

  /** Opens the initial gRPC RecognizeStreaming session. */
  start(): void {
    this.stopped = false
    this.openNewStream()
  }

  /** Sends a LINEAR16_PCM audio frame and enforces session byte/duration limits. */
  writeChunk(pcm16: Uint8Array): void {
    if (this.stopped || pcm16.byteLength === 0) return
    if (!this.activeStream) {
      this.openNewStream()
    }

    const elapsedMs = this.now() - this.sessionStartedAtMs
    const nextBytes = this.bytesSent + pcm16.byteLength

    if (
      nextBytes >= this.hardMaxSessionBytes ||
      elapsedMs >= this.hardMaxSessionDurationMs
    ) {
      this.reopen()
    }

    const stream = this.activeStream
    if (!stream) return

    try {
      stream.write(encodeAudioChunkRequest(pcm16))
      this.bytesSent += pcm16.byteLength
    } catch (err) {
      if (this.activeStream === stream) {
        this.activeStream = null
        this.pendingReopen = false
      }
      this.emit('error', err instanceof Error ? err : new Error(String(err)))
      return
    }

    const updatedElapsedMs = this.now() - this.sessionStartedAtMs
    if (
      this.bytesSent >= this.maxSessionBytes ||
      updatedElapsedMs >= this.maxSessionDurationMs
    ) {
      this.pendingReopen = true
    }
  }

  /** Called on VAD speech pause to finalize current utterance via silence_chunk and reopen if nearing limits. */
  markPause(): void {
    if (this.stopped || !this.activeStream) return
    try {
      this.activeStream.write(encodeSilenceChunkRequest(2000))
    } catch {
      // Ignore write errors on closing stream
    }
    const elapsedMs = this.now() - this.sessionStartedAtMs
    if (
      this.pendingReopen ||
      this.bytesSent >= this.maxSessionBytes ||
      elapsedMs >= this.maxSessionDurationMs
    ) {
      this.reopen()
    }
  }

  /** Gracefully closes the active gRPC stream and underlying client. */
  async stop(): Promise<void> {
    this.stopped = true
    this.pendingReopen = false
    if (this.activeStream) {
      const stream = this.activeStream
      this.activeStream = null
      this.intentionallyClosedStreams.add(stream)
      stream.end()
    }
    if (this.grpcClient) {
      this.grpcClient.close()
      this.grpcClient = null
    }
  }

  private reopen(): void {
    const previousStream = this.activeStream
    this.openNewStream()
    if (previousStream) {
      this.intentionallyClosedStreams.add(previousStream)
      previousStream.end()
    }
    this.emit('reopened')
  }

  private openNewStream(): void {
    const stream = this.createStream()
    this.activeStream = stream
    this.sessionStartedAtMs = this.now()
    this.bytesSent = 0
    this.pendingReopen = false

    stream.on('data', (raw: Uint8Array | Buffer) => {
      if (this.stopped) return
      try {
        const bytes = raw instanceof Uint8Array ? raw : new Uint8Array(raw)
        const decoded = decodeStreamingResponse(bytes)
        if (!decoded) return
        const event: YandexTranscriptEvent = {
          text: decoded.text,
          isFinal: decoded.type !== 'partial',
          ...(decoded.type === 'final_refinement' ? { isRefinement: true } : {})
        }
        this.emit(decoded.type, event)
      } catch (err) {
        this.emit('error', err instanceof Error ? err : new Error(String(err)))
      }
    })

    stream.on('error', (err: Error) => {
      // Ignore errors from stopped or intentionally closed/drained streams
      if (this.stopped || this.intentionallyClosedStreams.has(stream) || stream !== this.activeStream) {
        return
      }
      this.activeStream = null
      this.pendingReopen = false
      this.emit('error', err instanceof Error ? err : new Error(String(err)))
    })

    const handleUnexpectedClose = () => {
      if (this.stopped || this.intentionallyClosedStreams.has(stream) || stream !== this.activeStream) {
        return
      }
      this.activeStream = null
      this.pendingReopen = false
    }
    stream.on('end', handleUnexpectedClose)
    stream.on('close', handleUnexpectedClose)

    try {
      stream.write(
        encodeSessionOptionsRequest({
          sampleRateHertz: this.sampleRateHertz,
          languageCode: this.languageCode,
          model: this.model
        })
      )
    } catch (err) {
      if (this.activeStream === stream) {
        this.activeStream = null
        this.pendingReopen = false
      }
      this.emit('error', err instanceof Error ? err : new Error(String(err)))
    }
  }

  private createStream(): GrpcBidiStream {
    if (this.customStreamFactory) {
      return this.customStreamFactory()
    }

    if (!this.grpcClient) {
      this.grpcClient = new grpc.Client(this.endpoint, grpc.credentials.createSsl())
    }

    const metadata = new grpc.Metadata()
    const authHeader =
      this.apiKey.startsWith('Bearer ') || this.apiKey.startsWith('Api-Key ')
        ? this.apiKey
        : `Api-Key ${this.apiKey}`
    metadata.set('authorization', authHeader)
    if (this.folderId) {
      metadata.set('x-folder-id', this.folderId)
    }

    return this.grpcClient.makeBidiStreamRequest<Uint8Array, Uint8Array>(
      RECOGNIZE_STREAMING_PATH,
      (arg) => Buffer.from(arg),
      (buf) => new Uint8Array(buf),
      metadata
    ) as unknown as GrpcBidiStream
  }
}
