import { describe, expect, it } from 'vitest';
import type { ConfigProfile } from '../../shared/config/define-module-config';
import { TRANSCRIPTION_CONFIG } from './transcription.config';

const PROFILES: readonly ConfigProfile[] = ['development', 'production'];
const STT_TIMEOUT_CEILING_MS = 290_000;

describe('TRANSCRIPTION_CONFIG', () => {
    it.each(PROFILES)('keeps the STT timeout within the job deadline and 290 s (%s)', (profile) => {
        const config = TRANSCRIPTION_CONFIG.forProfile(profile);

        expect(config.sttTimeoutMs).toBeLessThanOrEqual(config.jobTimeoutMs);
        expect(config.sttTimeoutMs).toBeLessThanOrEqual(STT_TIMEOUT_CEILING_MS);
    });

    it.each(PROFILES)('keeps the previous default values (%s)', (profile) => {
        const config = TRANSCRIPTION_CONFIG.forProfile(profile);

        expect(config).toMatchObject({
            voiceModel: 'google/gemini-3.1-flash-lite',
            voiceMaxPerMinute: 20,
            meetingModel: 'elevenlabs/scribe-v2',
            sttTimeoutMs: 240_000,
            maxAudioBytes: 18_000_000,
            maxDurationSec: 4500,
            attempts: 3,
            concurrency: 2,
            jobTimeoutMs: 7_200_000,
            tasksWindowTokens: 60_000,
            tasksWindowMinutes: 30,
            tasksModel: 'anthropic/claude-haiku-5.5',
        });
        expect(config.language).toBeUndefined();
        expect(config.agentModel).toEqual({
            name: 'anthropic/claude-haiku-5.5',
            provider: 'openrouter',
            reasoningEffort: 'low',
            promptCache: true,
        });
    });
});
