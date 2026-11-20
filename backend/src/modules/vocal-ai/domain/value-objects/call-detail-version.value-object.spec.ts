import { describe, expect, it } from 'vitest';
import { CallDetailVersion } from './call-detail-version.value-object';

const t1 = new Date('2026-01-01T00:00:00.000Z');
const t2 = new Date('2026-02-01T00:00:00.000Z');

describe('CallDetailVersion', () => {
    it('builds key from rescoredAt when present', () => {
        const v = new CallDetailVersion({ scoredAt: t1, rescoredAt: t2, isTranscription: true });

        expect(v.key).toBe(`${t2.toISOString()}:true`);
    });

    it('falls back to scoredAt, then to none', () => {
        expect(
            new CallDetailVersion({ scoredAt: t1, rescoredAt: null, isTranscription: false }).key,
        ).toBe(`${t1.toISOString()}:false`);
        expect(
            new CallDetailVersion({ scoredAt: null, rescoredAt: null, isTranscription: false }).key,
        ).toBe('none:false');
    });

    it('is equal only when all three attributes match', () => {
        const a = new CallDetailVersion({ scoredAt: t1, rescoredAt: t2, isTranscription: true });

        expect(
            a.equals(
                new CallDetailVersion({ scoredAt: t1, rescoredAt: t2, isTranscription: true }),
            ),
        ).toBe(true);
        expect(
            a.equals(
                new CallDetailVersion({ scoredAt: t2, rescoredAt: t2, isTranscription: true }),
            ),
        ).toBe(false);
        expect(
            a.equals(
                new CallDetailVersion({ scoredAt: t1, rescoredAt: null, isTranscription: true }),
            ),
        ).toBe(false);
        expect(
            a.equals(
                new CallDetailVersion({ scoredAt: t1, rescoredAt: t2, isTranscription: false }),
            ),
        ).toBe(false);
    });

    it('distinguishes versions even when keys coincide', () => {
        const a = new CallDetailVersion({ scoredAt: t1, rescoredAt: null, isTranscription: true });
        const b = new CallDetailVersion({ scoredAt: null, rescoredAt: t1, isTranscription: true });

        expect(a.key).toBe(b.key);
        expect(a.equals(b)).toBe(false);
    });
});
