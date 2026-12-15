import { describe, expect, it } from 'vitest'
import {
  DEFAULT_PROMPTER_CONFIG,
  DEFAULT_VAD_CONFIG,
  LatencyMetricSchema,
  PrompterConfigSchema,
  PrompterEventSchema,
  VadConfigSchema,
  WindowModeSchema,
  computeLatencyBreakdown
} from './contracts'
import type { PrompterBackend } from '../main/prompter/backend-port'

describe('shared contracts', () => {
  describe('VadConfigSchema', () => {
    it('parses valid VAD config and applies defaults for empty object', () => {
      const parsed = VadConfigSchema.parse({})
      expect(parsed).toEqual(DEFAULT_VAD_CONFIG)
      expect(parsed.positiveSpeechThreshold).toBeGreaterThan(0)
      expect(parsed.negativeSpeechThreshold).toBeLessThan(parsed.positiveSpeechThreshold)
    })

    it('rejects out-of-range thresholds or negative durations', () => {
      expect(() => VadConfigSchema.parse({ positiveSpeechThreshold: 1.5 })).toThrow()
      expect(() => VadConfigSchema.parse({ negativeSpeechThreshold: -0.1 })).toThrow()
      expect(() => VadConfigSchema.parse({ redemptionMs: -10 })).toThrow()
    })
  })

  describe('PrompterConfigSchema', () => {
    it('hydrates missing fields with defaults for migration compatibility', () => {
      const migrated = PrompterConfigSchema.parse({
        systemPrompt: 'Custom prompt',
        swapChannels: true
      })

      expect(migrated.systemPrompt).toBe('Custom prompt')
      expect(migrated.swapChannels).toBe(true)
      expect(migrated.vadConfig).toEqual(DEFAULT_VAD_CONFIG)
      expect(migrated.openRouterModel).toBe(DEFAULT_PROMPTER_CONFIG.openRouterModel)
      expect(Array.isArray(migrated.funnelStages)).toBe(true)
      expect(Array.isArray(migrated.objections)).toBe(true)
    })

    it('validates funnelStages and objections structure', () => {
      const parsed = PrompterConfigSchema.parse({
        funnelStages: [{ id: 'needs', name: 'Выявление потребностей' }],
        objections: [{ id: 'price', trigger: 'Дорого', response: 'Покажите ROI' }]
      })

      expect(parsed.funnelStages[0]).toEqual({
        id: 'needs',
        name: 'Выявление потребностей',
        description: ''
      })
      expect(parsed.objections[0].trigger).toBe('Дорого')
    })
  })

  describe('LatencyMetricSchema', () => {
    it('validates T0..T4 timestamps and computes breakdown', () => {
      const metric = LatencyMetricSchema.parse({
        turnId: 'turn-1',
        t0SilenceStartMs: 1000,
        t1VadEndMs: 1400,
        t2SttFinalMs: 1550,
        t3LlmFirstTokenMs: 1850,
        t4LlmDoneMs: 2400
      })

      expect(computeLatencyBreakdown(metric)).toEqual({
        vadSilenceMs: 400,
        sttFinalMs: 150,
        llmTtftMs: 300,
        llmTotalMs: 850,
        totalToFirstTokenMs: 850
      })
    })
  })

  describe('PrompterEventSchema & WindowModeSchema', () => {
    it('validates all PrompterBackend domain event variants', () => {
      const events = [
        {
          type: 'transcript',
          turnId: 't1',
          speaker: 'client',
          text: 'Сколько стоит?',
          isFinal: true,
          startedAtMs: 1000
        },
        { type: 'suggestion_delta', turnId: 't1', delta: 'Уточните ' },
        { type: 'suggestion_done', turnId: 't1', fullText: 'Уточните бюджет' },
        { type: 'stage_updated', stage: 'Выявление потребностей' },
        {
          type: 'latency_metric',
          metric: {
            turnId: 't1',
            t0SilenceStartMs: 1000,
            t1VadEndMs: 1400,
            t2SttFinalMs: 1500,
            t3LlmFirstTokenMs: 1800,
            t4LlmDoneMs: 2100
          }
        },
        { type: 'error', code: 'STT_ERROR', message: 'Stream closed', recoverable: true }
      ]

      for (const ev of events) {
        expect(() => PrompterEventSchema.parse(ev)).not.toThrow()
      }
    })

    it('rejects unknown event type and invalid window mode', () => {
      expect(() => PrompterEventSchema.parse({ type: 'unknown' })).toThrow()
      expect(WindowModeSchema.parse('studio')).toBe('studio')
      expect(WindowModeSchema.parse('overlay')).toBe('overlay')
      expect(() => WindowModeSchema.parse('fullscreen')).toThrow()
    })

    it('supports PrompterBackend port contract typing', () => {
      const mockBackend: PrompterBackend = {
        start: async () => {},
        stop: async () => {},
        pushAudioChunk: () => {},
        updateConfig: () => {},
        onEvent: () => () => {}
      }
      expect(typeof mockBackend.start).toBe('function')
    })
  })
})
