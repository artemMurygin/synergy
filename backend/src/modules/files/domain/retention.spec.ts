import { describe, expect, it } from 'vitest';
import { InvalidRetentionError, Retention } from './retention';

const at = new Date('2026-03-01T09:00:00.000Z');

describe('Retention', () => {
    it('is expiring: only expiresAt is set', () => {
        const retention = Retention.expiring(at);

        expect(retention.expiresAt).toEqual(at);
        expect(retention.heldUntil).toBeNull();
        expect(retention.pinnedAt).toBeNull();
        expect(retention.isPinned).toBe(false);
        expect(retention.isHeld()).toBe(false);
    });

    it('is held: only heldUntil is set', () => {
        const retention = Retention.heldUntil(at);

        expect(retention.heldUntil).toEqual(at);
        expect(retention.expiresAt).toBeNull();
        expect(retention.pinnedAt).toBeNull();
        expect(retention.isPinned).toBe(false);
        expect(retention.isHeld()).toBe(true);
    });

    it('is pinned: both terms are empty', () => {
        const retention = Retention.pinned(at);

        expect(retention.pinnedAt).toEqual(at);
        expect(retention.heldUntil).toBeNull();
        expect(retention.expiresAt).toBeNull();
        expect(retention.isPinned).toBe(true);
        expect(retention.isHeld()).toBe(false);
    });

    it('rejects a pinned retention with a term', () => {
        expect(() => Retention.of({ heldUntil: null, expiresAt: at, pinnedAt: at })).toThrow(
            InvalidRetentionError,
        );
        expect(() => Retention.of({ heldUntil: at, expiresAt: null, pinnedAt: at })).toThrow(
            InvalidRetentionError,
        );
    });

    it('rejects an unpinned retention without exactly one term', () => {
        expect(() => Retention.of({ heldUntil: null, expiresAt: null })).toThrow(
            InvalidRetentionError,
        );
        expect(() => Retention.of({ heldUntil: at, expiresAt: at, pinnedAt: null })).toThrow(
            InvalidRetentionError,
        );
    });

    it('rejects an invalid pinnedAt date', () => {
        expect(() => Retention.pinned(new Date(Number.NaN))).toThrow(InvalidRetentionError);
    });

    it('is immutable and compared by value including pinnedAt', () => {
        const a = Retention.pinned(at);

        expect(a.equals(Retention.pinned(new Date(at.getTime())))).toBe(true);
        expect(a.equals(Retention.pinned(new Date(at.getTime() + 1)))).toBe(false);
        expect(a.equals(Retention.expiring(at))).toBe(false);
        expect(Object.isFrozen(a)).toBe(true);
    });
});
