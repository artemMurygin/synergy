import { z } from 'zod'

export const SpeakerChannelSchema = z.enum(['client', 'manager'])
export type SpeakerChannel = z.infer<typeof SpeakerChannelSchema>

export const VadEventSchema = z.enum(['speech_start', 'speech_end'])
export type VadEvent = z.infer<typeof VadEventSchema>

export const WindowModeSchema = z.enum(['studio', 'overlay'])
export type WindowMode = z.infer<typeof WindowModeSchema>

export const DEFAULT_VAD_CONFIG = {
  positiveSpeechThreshold: 0.55,
  negativeSpeechThreshold: 0.35,
  redemptionMs: 400,
  minSpeechMs: 250,
  preSpeechPadMs: 300
} as const

export const VadConfigSchema = z.object({
  positiveSpeechThreshold: z.number().min(0).max(1).default(DEFAULT_VAD_CONFIG.positiveSpeechThreshold),
  negativeSpeechThreshold: z.number().min(0).max(1).default(DEFAULT_VAD_CONFIG.negativeSpeechThreshold),
  redemptionMs: z.number().int().nonnegative().default(DEFAULT_VAD_CONFIG.redemptionMs),
  minSpeechMs: z.number().int().nonnegative().default(DEFAULT_VAD_CONFIG.minSpeechMs),
  preSpeechPadMs: z.number().int().nonnegative().default(DEFAULT_VAD_CONFIG.preSpeechPadMs)
})
export type VadConfig = z.infer<typeof VadConfigSchema>

export const FunnelStageSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  description: z.string().default('')
})
export type FunnelStage = z.infer<typeof FunnelStageSchema>

export const ObjectionRuleSchema = z.object({
  id: z.string().min(1),
  trigger: z.string().min(1),
  response: z.string().min(1)
})
export type ObjectionRule = z.infer<typeof ObjectionRuleSchema>

export const DEFAULT_SYSTEM_PROMPT =
  'Ты — ассистент менеджера по продажам в реальном времени. Дай 1-2 коротких, конкретных тезиса для ответа клиенту с учётом этапа воронки и базы возражений.'

export const DEFAULT_FUNNEL_STAGES: FunnelStage[] = [
  { id: 'greeting', name: 'Приветствие и контакт', description: 'Установление раппорта' },
  { id: 'needs', name: 'Выявление потребностей', description: 'Вопросы о задачах и болях клиента' },
  { id: 'presentation', name: 'Презентация решения', description: 'Связка продукта с потребностями' },
  { id: 'objections', name: 'Отработка возражений', description: 'Ответ на сомнения по цене, срокам, доверию' },
  { id: 'closing', name: 'Закрытие сделки', description: 'Фиксация следующего шага или оплаты' }
]

export const DEFAULT_OBJECTIONS: ObjectionRule[] = [
  {
    id: 'price',
    trigger: 'Дорого / нет бюджета',
    response: 'Уточните, с чем сравнивает клиент, и переведите фокус на окупаемость и рассрочку.'
  },
  {
    id: 'think',
    trigger: 'Нужно подумать',
    response: 'Спросите, какой именно вопрос остался открытым, чтобы снять его прямо сейчас.'
  }
]

export const DEFAULT_PROMPTER_CONFIG = {
  systemPrompt: DEFAULT_SYSTEM_PROMPT,
  funnelStages: DEFAULT_FUNNEL_STAGES,
  objections: DEFAULT_OBJECTIONS,
  openRouterModel: 'google/gemini-2.5-flash',
  openRouterApiKey: '',
  yandexApiKey: '',
  yandexFolderId: '',
  vadConfig: { ...DEFAULT_VAD_CONFIG },
  swapChannels: false
}

export const PrompterConfigSchema = z.object({
  systemPrompt: z.string().default(DEFAULT_SYSTEM_PROMPT),
  funnelStages: z.array(FunnelStageSchema).default(() => DEFAULT_FUNNEL_STAGES.map((s) => ({ ...s }))),
  objections: z.array(ObjectionRuleSchema).default(() => DEFAULT_OBJECTIONS.map((o) => ({ ...o }))),
  openRouterModel: z.string().default(DEFAULT_PROMPTER_CONFIG.openRouterModel),
  openRouterApiKey: z.string().default(''),
  yandexApiKey: z.string().default(''),
  yandexFolderId: z.string().default(''),
  vadConfig: VadConfigSchema.default(() => ({ ...DEFAULT_VAD_CONFIG })),
  swapChannels: z.boolean().default(false)
})
export type PrompterConfig = z.infer<typeof PrompterConfigSchema>

export const LatencyMetricSchema = z.object({
  turnId: z.string().min(1),
  t0SilenceStartMs: z.number().nonnegative(),
  t1VadEndMs: z.number().nonnegative(),
  t2SttFinalMs: z.number().nonnegative(),
  t3LlmFirstTokenMs: z.number().nonnegative(),
  t4LlmDoneMs: z.number().nonnegative()
})
export type LatencyMetric = z.infer<typeof LatencyMetricSchema>

export interface LatencyBreakdown {
  vadSilenceMs: number
  sttFinalMs: number
  llmTtftMs: number
  llmTotalMs: number
  totalToFirstTokenMs: number
}

/** Computes stage-by-stage latency durations (ms) from T0..T4 timestamps. */
export function computeLatencyBreakdown(metric: LatencyMetric): LatencyBreakdown {
  return {
    vadSilenceMs: Math.max(0, metric.t1VadEndMs - metric.t0SilenceStartMs),
    sttFinalMs: Math.max(0, metric.t2SttFinalMs - metric.t1VadEndMs),
    llmTtftMs: Math.max(0, metric.t3LlmFirstTokenMs - metric.t2SttFinalMs),
    llmTotalMs: Math.max(0, metric.t4LlmDoneMs - metric.t2SttFinalMs),
    totalToFirstTokenMs: Math.max(0, metric.t3LlmFirstTokenMs - metric.t0SilenceStartMs)
  }
}

export const PrompterEventSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('transcript'),
    turnId: z.string().min(1),
    speaker: SpeakerChannelSchema,
    text: z.string(),
    isFinal: z.boolean(),
    startedAtMs: z.number().nonnegative()
  }),
  z.object({
    type: z.literal('suggestion_delta'),
    turnId: z.string().min(1),
    delta: z.string()
  }),
  z.object({
    type: z.literal('suggestion_done'),
    turnId: z.string().min(1),
    fullText: z.string()
  }),
  z.object({
    type: z.literal('stage_updated'),
    stage: z.string().min(1),
    reason: z.string().optional()
  }),
  z.object({
    type: z.literal('latency_metric'),
    metric: LatencyMetricSchema
  }),
  z.object({
    type: z.literal('error'),
    code: z.string().min(1),
    message: z.string().min(1),
    recoverable: z.boolean().optional()
  })
])
export type PrompterEvent = z.infer<typeof PrompterEventSchema>

export { PROMPTER_IPC_CHANNELS } from './ipc-channels'
