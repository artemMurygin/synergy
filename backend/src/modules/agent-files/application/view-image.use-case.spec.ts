import type { PinoLogger } from 'nestjs-pino';
import { describe, expect, it, vi, type Mock } from 'vitest';
import { AgentRunContext } from '../../../shared/agent-capability/agent-run-context';
import { ImageDescription } from '../domain/image-description';
import type { FindOwnedFileResult } from '../domain/ports/user-files.port';
import { ViewImageUseCase } from './view-image.use-case';

const ctx = AgentRunContext.create({ userId: 'u1', threadId: 't1' });
const original = Buffer.from('ORIGINAL');
const resized = Buffer.from('RESIZED');

const imageFile: FindOwnedFileResult = {
    status: 'found',
    file: { id: 'f1', name: 'a.png', mediaType: 'image/png', kind: 'image', sizeBytes: 8 },
};

function build(found: FindOwnedFileResult = imageFile): {
    files: { findOwned: Mock; open: Mock; saveDocument: Mock };
    resizer: { toJpeg: Mock };
    vision: { describe: Mock };
    useCase: ViewImageUseCase;
} {
    const files = {
        findOwned: vi.fn().mockResolvedValue(found),
        open: vi.fn().mockResolvedValue(original),
        saveDocument: vi.fn(),
    };
    const resizer = { metadata: vi.fn(), toJpeg: vi.fn().mockResolvedValue(resized) };
    const vision = { describe: vi.fn().mockResolvedValue(ImageDescription.of('На фото кот')) };
    const useCase = new ViewImageUseCase(files, resizer, vision, 2000, {
        setContext: vi.fn(),
        info: vi.fn(),
        warn: vi.fn(),
    } as unknown as PinoLogger);
    return { files, resizer, vision, useCase };
}

describe('ViewImageUseCase', () => {
    it('resizes the owned image, asks vision and returns the text', async () => {
        const { files, resizer, vision, useCase } = build();

        const result = await useCase.execute({ ctx, fileId: 'f1', question: 'Что на фото?' });

        expect(result.text).toBe('На фото кот');
        expect(files.findOwned).toHaveBeenCalledWith('u1', 'f1');
        expect(resizer.toJpeg).toHaveBeenCalledWith(original, 2000);
        expect(vision.describe).toHaveBeenCalledWith(
            { data: resized, mediaType: 'image/jpeg' },
            'Что на фото?',
        );
    });

    it('answers "файл не найден" for a foreign or missing file without touching vision', async () => {
        const { files, vision, useCase } = build({ status: 'not_found' });

        const result = await useCase.execute({ ctx, fileId: 'f1' });

        expect(result.text).toMatch(/файл не найден/i);
        expect(files.open).not.toHaveBeenCalled();
        expect(vision.describe).not.toHaveBeenCalled();
    });

    it('answers "срок хранения истёк" for an expired file', async () => {
        const { vision, useCase } = build({ status: 'expired' });

        const result = await useCase.execute({ ctx, fileId: 'f1' });

        expect(result.text).toMatch(/срок хранения истёк/i);
        expect(vision.describe).not.toHaveBeenCalled();
    });

    it.each(['document', 'recording'] as const)('rejects a %s as not an image', async (kind) => {
        const { vision, useCase } = build({
            status: 'found',
            file: { id: 'f1', name: 'x', mediaType: 'application/pdf', kind, sizeBytes: 1 },
        });

        const result = await useCase.execute({ ctx, fileId: 'f1' });

        expect(result.text).toMatch(/это не изображение/i);
        expect(result.text).toMatch(/документ/i);
        expect(vision.describe).not.toHaveBeenCalled();
    });

    it('answers "файл не найден" when the content cannot be opened', async () => {
        const { files, useCase } = build();
        files.open.mockResolvedValue(null);

        const result = await useCase.execute({ ctx, fileId: 'f1' });

        expect(result.text).toMatch(/файл не найден/i);
    });

    it('turns a vision error into a message instead of throwing', async () => {
        const { vision, useCase } = build();
        vision.describe.mockRejectedValue(new Error('timeout'));

        const result = await useCase.execute({ ctx, fileId: 'f1' });

        expect(result.text).toMatch(/не удалось прочитать изображение/i);
    });

    it('turns a resize error (corrupted image) into a message instead of throwing', async () => {
        const { resizer, vision, useCase } = build();
        resizer.toJpeg.mockRejectedValue(new Error('bad image'));

        const result = await useCase.execute({ ctx, fileId: 'f1' });

        expect(result.text).toMatch(/не удалось прочитать изображение/i);
        expect(vision.describe).not.toHaveBeenCalled();
    });
});
