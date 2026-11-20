import { describe, expect, it } from 'vitest';
import { ArgumentInvalidError } from '../../../../shared/errors';
import { CallFileInfo } from './call-file-info.value-object';

const base = {
    fileId: 7,
    name: 'call',
    extension: 'mp3',
    sizeKb: 120,
    durationSeconds: 65,
    isDeleted: false,
};

describe('CallFileInfo', () => {
    it('stores file attributes', () => {
        const info = new CallFileInfo(base);

        expect(info.fileId).toBe(7);
        expect(info.name).toBe('call');
        expect(info.extension).toBe('mp3');
        expect(info.sizeKb).toBe(120);
        expect(info.durationSeconds).toBe(65);
        expect(info.isDeleted).toBe(false);
    });

    it('accepts zero duration and size', () => {
        const info = new CallFileInfo({ ...base, sizeKb: 0, durationSeconds: 0 });

        expect(info.durationSeconds).toBe(0);
    });

    it('rejects negative duration', () => {
        expect(() => new CallFileInfo({ ...base, durationSeconds: -1 })).toThrow(
            ArgumentInvalidError,
        );
    });

    it('rejects negative size', () => {
        expect(() => new CallFileInfo({ ...base, sizeKb: -5 })).toThrow(ArgumentInvalidError);
    });

    it('does not carry a download url', () => {
        const info = new CallFileInfo({ ...base, file_url: 'https://x' } as never);

        expect(JSON.stringify(info.unpack())).not.toContain('https://x');
        expect(info).not.toHaveProperty('fileUrl');
    });

    it('compares by value', () => {
        expect(new CallFileInfo(base).equals(new CallFileInfo({ ...base }))).toBe(true);
        expect(new CallFileInfo(base).equals(new CallFileInfo({ ...base, isDeleted: true }))).toBe(
            false,
        );
    });
});
