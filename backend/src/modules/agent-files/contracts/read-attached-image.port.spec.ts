import type { PinoLogger } from 'nestjs-pino';
import { describe, expect, it, vi, type Mock } from 'vitest';
import { AgentRunContext } from '../../../shared/agent-capability/agent-run-context';
import { ViewImageUseCase } from '../application/view-image.use-case';
import { ImageDescription } from '../domain/image-description';
import type { FindOwnedFileResult } from '../domain/ports/user-files.port';
import { ViewImageAttachedImageReader } from '../infrastructure/view-image-attached-image-reader';
import { ImageUnreadableError, type ReadAttachedImagePort } from './read-attached-image.port';

const ctx = AgentRunContext.create({ userId: 'u1', threadId: 't1' });

const imageFile: FindOwnedFileResult = {
    status: 'found',
    file: { id: 'f1', name: 'a.png', mediaType: 'image/png', kind: 'image', sizeBytes: 8 },
};

function build(found: FindOwnedFileResult = imageFile): {
    vision: { describe: Mock };
    port: ReadAttachedImagePort;
} {
    const files = {
        findOwned: vi.fn().mockResolvedValue(found),
        open: vi.fn().mockResolvedValue(Buffer.from('ORIGINAL')),
        saveDocument: vi.fn(),
    };
    const resizer = {
        metadata: vi.fn(),
        toJpeg: vi.fn().mockResolvedValue(Buffer.from('RESIZED')),
    };
    const vision = {
        describe: vi.fn().mockResolvedValue(ImageDescription.of('Python, от 3 лет опыта')),
    };
    const viewImage = new ViewImageUseCase(files, resizer, vision, 2000, {
        setContext: vi.fn(),
        info: vi.fn(),
        warn: vi.fn(),
    } as unknown as PinoLogger);
    const port: ReadAttachedImagePort = new ViewImageAttachedImageReader(viewImage);
    return { vision, port };
}

describe('ReadAttachedImagePort over ViewImageUseCase', () => {
    it('returns the text of the image and passes the question to vision', async () => {
        const { vision, port } = build();

        const text = await port.read(ctx, 'f1', 'перепиши требования дословно');

        expect(text).toBe('Python, от 3 лет опыта');
        expect(vision.describe).toHaveBeenCalledWith(
            expect.objectContaining({ mediaType: 'image/jpeg' }),
            'перепиши требования дословно',
        );
    });

    it('throws ImageUnreadableError when the vision model fails', async () => {
        const { vision, port } = build();
        vision.describe.mockRejectedValue(new Error('timeout'));

        await expect(port.read(ctx, 'f1', 'q')).rejects.toBeInstanceOf(ImageUnreadableError);
    });

    it.each<FindOwnedFileResult>([
        { status: 'not_found' },
        { status: 'expired' },
        {
            status: 'found',
            file: {
                id: 'f1',
                name: 'x',
                mediaType: 'application/pdf',
                kind: 'document',
                sizeBytes: 1,
            },
        },
    ])(
        'throws ImageUnreadableError when the file cannot be read as an image (%o)',
        async (found) => {
            const { vision, port } = build(found);

            await expect(port.read(ctx, 'f1', 'q')).rejects.toBeInstanceOf(ImageUnreadableError);
            expect(vision.describe).not.toHaveBeenCalled();
        },
    );

    it('throws ImageUnreadableError when no vision model is configured', async () => {
        const port = new ViewImageAttachedImageReader(null);

        await expect(port.read(ctx, 'f1', 'q')).rejects.toBeInstanceOf(ImageUnreadableError);
    });
});
