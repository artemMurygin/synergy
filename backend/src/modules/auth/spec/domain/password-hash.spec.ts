import { describe, expect, it } from 'vitest';
import { InvalidPasswordHashError } from '../../domain/errors';
import { PasswordHash } from '../../domain/password-hash';

describe('PasswordHash.ofArgon2', () => {
    it('accepts a string with the argon2id prefix as is', () => {
        const value = '$argon2id$v=19$m=65536,t=3,p=4$c2FsdA$aGFzaA';

        expect(PasswordHash.ofArgon2(value).value).toBe(value);
    });

    it.each(['', 'plain-text', '$2b$10$abcdefghijk', '$argon2i$v=19$m=1$x$y', ' $argon2id$x'])(
        'rejects %j',
        (value) => {
            expect(() => PasswordHash.ofArgon2(value)).toThrow(InvalidPasswordHashError);
        },
    );
});
