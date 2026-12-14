import { describe, expect, it } from 'vitest';
import { InvalidRemoteFileIdError } from '../../../domain/errors';
import { RemoteFileId } from '../../../domain/google/remote-file-id';

describe('RemoteFileId', () => {
    it('принимает буквы, цифры, дефис и подчёркивание', () => {
        expect(RemoteFileId.of('1aB_c-9')).toBe('1aB_c-9');
    });

    it('принимает длину 200 и отклоняет 201', () => {
        expect(RemoteFileId.of('a'.repeat(200))).toHaveLength(200);
        expect(() => RemoteFileId.of('a'.repeat(201))).toThrow(InvalidRemoteFileIdError);
    });

    it.each(['', 'a b', 'a/b', 'a.b', '../x', 'а1', 'a\n'])('отклоняет %j', (value) => {
        expect(() => RemoteFileId.of(value)).toThrow(InvalidRemoteFileIdError);
    });
});
