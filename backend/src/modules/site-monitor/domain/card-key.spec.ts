import { describe, expect, it } from 'vitest';
import { CardKey, InvalidCardKeyError } from './card-key';

describe('CardKey', () => {
    const hex = 'a'.repeat(64);

    it('accepts 64 lowercase hex chars', () => {
        expect(CardKey.parse(hex).value).toBe(hex);
    });

    it.each([
        '',
        'a'.repeat(63),
        'a'.repeat(65),
        'A'.repeat(64),
        'g'.repeat(64),
        '../' + 'a'.repeat(61),
    ])('rejects %s', (raw) => {
        expect(() => CardKey.parse(raw)).toThrow(InvalidCardKeyError);
    });
});
