import { describe, expect, it } from 'vitest';
import { ArgumentInvalidError } from '../../../../shared/errors';
import { CallSpeechStats } from './call-speech-stats.value-object';

describe('CallSpeechStats.fromApi', () => {
    it('parses VocalAI strings into numbers', () => {
        const stats = CallSpeechStats.fromApi({
            managerSpeechSpeed: '1.61',
            managerSpeechPart: '54.54%',
            clientSpeechSpeed: '2',
            clientSpeechPart: '45.46%',
        });

        expect(stats.managerSpeed).toBe(1.61);
        expect(stats.managerPart).toBe(54.54);
        expect(stats.clientSpeed).toBe(2);
        expect(stats.clientPart).toBe(45.46);
    });

    it('gives null for empty, missing or invalid values', () => {
        const stats = CallSpeechStats.fromApi({
            managerSpeechSpeed: '',
            managerSpeechPart: 'abc',
            clientSpeechSpeed: null,
        });

        expect(stats.managerSpeed).toBeNull();
        expect(stats.managerPart).toBeNull();
        expect(stats.clientSpeed).toBeNull();
        expect(stats.clientPart).toBeNull();
    });

    it('accepts boundary shares 0 and 100', () => {
        const stats = CallSpeechStats.fromApi({
            managerSpeechPart: '0%',
            clientSpeechPart: '100%',
        });

        expect(stats.managerPart).toBe(0);
        expect(stats.clientPart).toBe(100);
    });

    it('rejects share outside 0..100', () => {
        expect(() => CallSpeechStats.fromApi({ managerSpeechPart: '100.5%' })).toThrow(
            ArgumentInvalidError,
        );
        expect(() => CallSpeechStats.fromApi({ clientSpeechPart: '-1%' })).toThrow(
            ArgumentInvalidError,
        );
    });

    it('works with all-null input', () => {
        const stats = CallSpeechStats.fromApi({});

        expect(stats.managerSpeed).toBeNull();
    });
});
