import { defineModuleConfig } from '../../shared/config/define-module-config';
import type { ChatModelSetting } from '../../shared/llm';

const MEETINGS_AGENT_MODEL: ChatModelSetting = {
    name: 'anthropic/claude-haiku-5.5',
    provider: 'openrouter',
    reasoningEffort: 'low',
    promptCache: true,
};

/**
 * Настройки модуля transcription: голос, расшифровка встреч, извлечение задач, модель агента.
 * Ключ и адрес OpenRouter (`OPENROUTER_API_KEY`, `OPENROUTER_BASE_URL`) остаются в env.
 * Профильных различий нет. Таймаут STT не больше дедлайна job'а и 290 000 мс.
 */
export const TRANSCRIPTION_CONFIG = defineModuleConfig({
    base: {
        // Голосовые Telegram и HTTP.
        voiceModel: 'google/gemini-3.1-flash-lite',
        voiceMaxPerMinute: 20,
        // Расшифровка встреч целым файлом (OpenRouter STT).
        meetingModel: 'elevenlabs/scribe-v2',
        sttTimeoutMs: 240_000,
        maxAudioBytes: 18_000_000,
        language: undefined as string | undefined,
        maxDurationSec: 4500,
        attempts: 3,
        concurrency: 2,
        jobTimeoutMs: 7_200_000,
        // Извлечение задач из расшифровки.
        tasksModel: 'anthropic/claude-haiku-5.5',
        tasksWindowTokens: 60_000,
        tasksWindowMinutes: 30,
        // Специалист по встречам.
        agentModel: MEETINGS_AGENT_MODEL,
    },
    development: {},
    production: {},
});
