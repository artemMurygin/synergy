import { describe, expect, it } from 'vitest';
import { InvalidRequestAttachmentsError } from './errors';
import { MAX_REQUEST_ATTACHMENTS, RequestAttachments } from './request-attachments';

const ids = (n: number): string[] => Array.from({ length: n }, (_, i) => `file-${String(i)}`);

describe('RequestAttachments', () => {
    it('empty has no files', () => {
        expect(RequestAttachments.empty().fileIds).toEqual([]);
    });

    it('keeps order', () => {
        expect(RequestAttachments.of(['b', 'a', 'c']).fileIds).toEqual(['b', 'a', 'c']);
    });

    it('allows exactly the limit and rejects limit + 1', () => {
        expect(MAX_REQUEST_ATTACHMENTS).toBe(10);
        expect(RequestAttachments.of(ids(MAX_REQUEST_ATTACHMENTS)).fileIds).toHaveLength(10);
        expect(() => RequestAttachments.of(ids(MAX_REQUEST_ATTACHMENTS + 1))).toThrow(
            InvalidRequestAttachmentsError,
        );
    });

    it('rejects duplicates', () => {
        expect(() => RequestAttachments.of(['a', 'b', 'a'])).toThrow(
            InvalidRequestAttachmentsError,
        );
    });

    it('includes', () => {
        const a = RequestAttachments.of(['a', 'b']);
        expect(a.includes('a')).toBe(true);
        expect(a.includes('z')).toBe(false);
    });

    it('without returns a new instance and keeps the order of the rest', () => {
        const a = RequestAttachments.of(['a', 'b', 'c']);
        const b = a.without('b');
        expect(b).not.toBe(a);
        expect(b.fileIds).toEqual(['a', 'c']);
        expect(a.fileIds).toEqual(['a', 'b', 'c']);
    });
});
