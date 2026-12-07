import { describe, expect, it } from 'vitest';
import { Login } from '../../domain/login';
import { PasswordHash } from '../../domain/password-hash';
import { User } from '../../domain/user';

const createdAt = new Date('2026-02-03T04:05:06Z');

describe('User.create', () => {
    it('creates a user with the given flags and dates', () => {
        const hash = PasswordHash.of('h');

        const user = User.create({
            id: 'u1',
            login: Login.of('Ivan'),
            passwordHash: hash,
            mustChangePassword: false,
            isActive: false,
            createdAt,
        });

        expect(user.id).toBe('u1');
        expect(user.login.value).toBe('ivan');
        expect(user.passwordHash).toBe(hash);
        expect(user.mustChangePassword).toBe(false);
        expect(user.isActive).toBe(false);
        expect(user.createdAt).toEqual(createdAt);
        expect(user.passwordChangedAt).toEqual(createdAt);
        expect(user.roleIds).toEqual([]);
    });

    it('createWithTemporaryPassword delegates with mustChangePassword and isActive', () => {
        const user = User.createWithTemporaryPassword({
            id: 'u2',
            login: Login.of('anna'),
            passwordHash: PasswordHash.of('h'),
            now: createdAt,
        });

        expect(user.mustChangePassword).toBe(true);
        expect(user.isActive).toBe(true);
        expect(user.createdAt).toEqual(createdAt);
        expect(user.passwordChangedAt).toEqual(createdAt);
    });
});
