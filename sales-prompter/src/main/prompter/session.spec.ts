import { describe, expect, it } from 'vitest'
import { PrompterConfigSchema } from '../../shared/contracts'
import { PrompterSession } from './session'

describe('PrompterSession', () => {
  const baseConfig = PrompterConfigSchema.parse({
    openRouterApiKey: 'or-key',
    yandexApiKey: 'ya-key'
  })

  it('initializes with default first funnel stage and empty history', () => {
    const session = new PrompterSession(baseConfig, {
      sessionId: 'sess-1',
      now: () => 1000
    })

    expect(session.sessionId).toBe('sess-1')
    expect(session.startedAtMs).toBe(1000)
    expect(session.getCurrentStage()).toBe('Приветствие и контакт')
    expect(session.getTurns()).toEqual([])
    expect(session.getMetrics()).toEqual([])
  })

  it('updates partial transcript in place and finalizes utterance', () => {
    let time = 1000
    const session = new PrompterSession(baseConfig, { now: () => time })

    session.markVadSpeechStart('client', 1000)
    time = 1200
    const partial = session.upsertTranscript('client', 'Сколько', false)
    expect(partial.isFinal).toBe(false)
    expect(partial.startedAtMs).toBe(1000)

    time = 1500
    const updated = session.upsertTranscript('client', 'Сколько стоит курс?', true)
    expect(updated.id).toBe(partial.id)
    expect(updated.text).toBe('Сколько стоит курс?')
    expect(updated.isFinal).toBe(true)
    expect(updated.timestamps.t2SttFinalMs).toBe(1500)
    expect(session.getTurns()).toHaveLength(1)
  })

  it('sorts turns by startedAtMs when speakers interrupt each other', () => {
    let time = 1000
    const session = new PrompterSession(baseConfig, { now: () => time })

    // Client starts speaking at 1000ms, manager interrupts at 1200ms and finishes first at 1400ms
    session.markVadSpeechStart('client', 1000)
    session.upsertTranscript('client', 'Я хотел уточнить...', false)

    time = 1200
    session.markVadSpeechStart('manager', 1200)
    time = 1400
    session.upsertTranscript('manager', 'Да, слушаю вас', true)

    time = 1800
    session.upsertTranscript('client', 'Я хотел уточнить стоимость', true)

    const turns = session.getTurns()
    expect(turns.map((t) => t.speaker)).toEqual(['client', 'manager'])
    expect(turns.map((t) => t.startedAtMs)).toEqual([1000, 1200])
  })

  it('tracks T0..T4 timestamps and builds LatencyMetric for client turn', () => {
    let time = 1000
    const session = new PrompterSession(baseConfig, { now: () => time })

    session.markVadSpeechStart('client', 1000)
    session.upsertTranscript('client', 'Дороговато', false)

    // T0 = 2000 (silence start), T1 = 2400 (VAD speech_end)
    time = 2400
    session.markVadSpeechEnd('client', 2000, 2400)

    // T2 = 2700 (STT final)
    time = 2700
    const finalTurn = session.upsertTranscript('client', 'Дороговато для меня', true)

    // T3 = 3000 (LLM first token), T4 = 3500 (LLM done)
    session.markLlmFirstToken(finalTurn.id, 3000)
    const metric = session.completeLlmMetric(finalTurn.id, 3500)

    expect(metric).toEqual({
      turnId: finalTurn.id,
      t0SilenceStartMs: 2000,
      t1VadEndMs: 2400,
      t2SttFinalMs: 2700,
      t3LlmFirstTokenMs: 3000,
      t4LlmDoneMs: 3500
    })
    expect(session.getMetrics()).toEqual([metric])
  })

  it('applies VAD T0/T1 even if speech_end arrives before any transcript', () => {
    let time = 500
    const session = new PrompterSession(baseConfig, { now: () => time })

    session.markVadSpeechStart('client', 500)
    session.markVadSpeechEnd('client', 800, 1200)

    time = 1450
    const turn = session.upsertTranscript('client', 'Алло', true)
    expect(turn.startedAtMs).toBe(500)
    expect(turn.timestamps.t0SilenceStartMs).toBe(800)
    expect(turn.timestamps.t1VadEndMs).toBe(1200)
    expect(turn.timestamps.t2SttFinalMs).toBe(1450)
  })

  it('tracks current funnel stage and config updates', () => {
    const session = new PrompterSession(baseConfig)
    session.setCurrentStage('Отработка возражений')
    expect(session.getCurrentStage()).toBe('Отработка возражений')

    const updatedConfig = PrompterConfigSchema.parse({
      ...baseConfig,
      openRouterModel: 'openai/gpt-4o-mini'
    })
    session.updateConfig(updatedConfig)
    expect(session.getConfig().openRouterModel).toBe('openai/gpt-4o-mini')
  })

  it('attaches late speech_end to the just-finalized turn without polluting the next turn', () => {
    let time = 1000
    const session = new PrompterSession(baseConfig, { now: () => time })

    session.markVadSpeechStart('client', 1000)
    session.upsertTranscript('client', 'Дорого', false, 1200)

    // STT final arrives before Silero VAD redemptionMs expires
    time = 1600
    const turn1 = session.upsertTranscript('client', 'Дороговато', true, 1600)

    // Late VAD speech_end arrives afterward
    time = 1750
    session.markVadSpeechEnd('client', 1450, 1750)

    session.markLlmFirstToken(turn1.id, 2000)
    const metric1 = session.completeLlmMetric(turn1.id, 2300)
    expect(metric1).toEqual({
      turnId: turn1.id,
      t0SilenceStartMs: 1450,
      t1VadEndMs: 1750,
      t2SttFinalMs: 1600,
      t3LlmFirstTokenMs: 2000,
      t4LlmDoneMs: 2300
    })

    // Next turn must NOT inherit turn1's T0/T1
    time = 3000
    session.markVadSpeechStart('client', 3000)
    time = 3200
    const turn2 = session.upsertTranscript('client', 'А скидка есть?', true, 3200)
    expect(turn2.timestamps.t0SilenceStartMs).toBeUndefined()
    expect(turn2.timestamps.t1VadEndMs).toBeUndefined()
  })
})
