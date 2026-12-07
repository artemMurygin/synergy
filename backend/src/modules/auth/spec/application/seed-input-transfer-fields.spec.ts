import { describe, expect, it } from 'vitest';
import { parseSeedInput } from '../../application/seed-users.cli';

const file = (extra: Record<string, unknown>): string =>
    JSON.stringify({
        users: [{ login: 'ivan', lastName: 'Иванов', firstName: 'Иван', ...extra }],
    });

describe('parseSeedInput transfer fields', () => {
    it('accepts passwordHash, mustChangePassword and isActive', () => {
        const input = parseSeedInput(
            file({ passwordHash: '$argon2id$x', mustChangePassword: false, isActive: false }),
        );

        expect(input.users[0]).toMatchObject({
            passwordHash: '$argon2id$x',
            mustChangePassword: false,
            isActive: false,
        });
    });

    it('works without them', () => {
        const entry = parseSeedInput(file({})).users[0];

        expect(entry).not.toHaveProperty('passwordHash');
    });

    it.each([
        { passwordHash: '' },
        { passwordHash: 5 },
        { mustChangePassword: 'no' },
        { isActive: 1 },
    ])('rejects %j', (extra) => {
        expect(() => parseSeedInput(file(extra))).toThrow();
    });

    it('keeps the legacy format unchanged', () => {
        const input = parseSeedInput('[{"login":"a","password":"p","roles":["admin"]}]');

        expect(input).toEqual({
            departments: [],
            users: [{ login: 'a', password: 'p', roles: ['admin'] }],
        });
        expect(() => parseSeedInput('[{"login":"a","isActive":false}]')).toThrow();
    });
});
