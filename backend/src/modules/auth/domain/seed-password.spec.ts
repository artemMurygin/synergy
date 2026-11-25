import { describe, expect, it } from 'vitest';
import { mergeSeedPasswords, type SeedPasswordEntry } from './seed-password';

const entry = (userId: string, temporaryPassword = `pw-${userId}`): SeedPasswordEntry => ({
    userId,
    login: `login-${userId}`,
    temporaryPassword,
});

describe('mergeSeedPasswords', () => {
    it('starts a new batch', () => {
        const now = new Date('2026-11-25T10:00:00.000Z');
        expect(mergeSeedPasswords(null, [entry('a')], now)).toEqual({
            createdAt: '2026-11-25T10:00:00.000Z',
            updatedAt: '2026-11-25T10:00:00.000Z',
            passwords: [entry('a')],
        });
    });

    it('appends to the unclaimed entries, keeps the first write time, the newest entry wins', () => {
        const existing = {
            createdAt: '2026-11-25T09:00:00.000Z',
            updatedAt: '2026-11-25T09:00:00.000Z',
            passwords: [entry('a'), entry('b')],
        };
        const merged = mergeSeedPasswords(
            existing,
            [entry('b', 'new'), entry('c')],
            new Date('2026-11-25T10:00:00.000Z'),
        );
        expect(merged).toEqual({
            createdAt: '2026-11-25T09:00:00.000Z',
            updatedAt: '2026-11-25T10:00:00.000Z',
            passwords: [entry('a'), entry('b', 'new'), entry('c')],
        });
        expect(existing.passwords).toHaveLength(2);
    });
});
