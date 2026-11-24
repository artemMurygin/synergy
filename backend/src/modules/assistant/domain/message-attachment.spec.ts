import { describe, expect, it } from 'vitest';
import { InvalidMessageAttachmentError, MessageAttachment } from './message-attachment';

const props = {
    fileId: 'f-1',
    position: 0,
    name: 'a.png',
    mediaType: 'image/png',
    kind: 'image' as const,
    sizeBytes: 10,
    status: 'active' as const,
};

describe('MessageAttachment', () => {
    it('accepts the image kind', () => {
        expect(MessageAttachment.of(props).kind).toBe('image');
    });

    it('rejects an unknown kind', () => {
        expect(() => MessageAttachment.of({ ...props, kind: 'video' } as never)).toThrow(
            InvalidMessageAttachmentError,
        );
    });
});
