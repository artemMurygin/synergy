import { InvalidPasswordHashError } from './errors';

const ARGON2ID_PREFIX = '$argon2id$';

export class PasswordHash {
    private constructor(readonly value: string) {}

    static of(value: string): PasswordHash {
        if (value.length === 0) throw new Error('Password hash must not be empty');
        return new PasswordHash(value);
    }

    /** A hash taken as is (user transfer): only argon2id is accepted. */
    static ofArgon2(value: string): PasswordHash {
        if (!value.startsWith(ARGON2ID_PREFIX)) {
            throw new InvalidPasswordHashError('Password hash must be an argon2id hash');
        }
        return new PasswordHash(value);
    }
}
