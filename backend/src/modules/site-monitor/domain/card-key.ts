import { ArgumentInvalidError } from '../../../shared/errors';

export class InvalidCardKeyError extends ArgumentInvalidError {}

const SHA256_HEX = /^[0-9a-f]{64}$/;

/** Ключ карточки монитора (sha256 hex): безопасен для URL и ключей S3. */
export class CardKey {
    private constructor(readonly value: string) {}

    static parse(raw: string): CardKey {
        if (!SHA256_HEX.test(raw)) {
            throw new InvalidCardKeyError('Card key must be 64 lowercase hex characters');
        }
        return new CardKey(raw);
    }

    equals(other: CardKey): boolean {
        return this.value === other.value;
    }
}
