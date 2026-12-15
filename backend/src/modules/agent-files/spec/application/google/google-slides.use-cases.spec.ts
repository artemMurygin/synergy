import type { SlideSummary } from '../../../domain/ports/google-slides.port';
import type { PinoLogger } from 'nestjs-pino';
import { describe, expect, it, vi } from 'vitest';
import { AgentRunContext } from '../../../../../shared/agent-capability';
import { GoogleFilesUseCases } from '../../../application/google/google-files.use-cases';
import { VerificationLedgers } from '../../../application/google/verification-ledgers';
import { GoogleSlidesUseCases } from '../../../application/google/google-slides.use-cases';
import { InMemoryWorkspaceStorage } from '../../../application/test-doubles';
import { WorkspaceFactory } from '../../../application/workspace-factory';
import { ForeignRemoteDocumentError, InvalidRemoteSpecError } from '../../../domain/errors';
import { ChatBinding } from '../../../domain/google/chat-binding';
import { DocumentTemplate, TemplateCatalog } from '../../../domain/google/document-template';
import { RemoteFileId } from '../../../domain/google/remote-file-id';
import { NormalizedSlideBox } from '../../../domain/google/normalized-slide-box';
import { SlideSpec, type SlideOperation } from '../../../domain/google/slide-operations';
import { type UserFilesPort } from '../../../domain/ports/user-files.port';
import { WorkspaceFileName } from '../../../domain/workspace-file-name';
import { WorkspaceLimits } from '../../../domain/workspace-limits';
import { InMemoryGoogleDrive, InMemoryGoogleSlides } from '../../support/google-doubles';

const catalog = TemplateCatalog.of([
    DocumentTemplate.of({
        key: 'corp',
        kind: 'presentation',
        fileId: 'x',
        title: 'Корп',
        purpose: 'p',
    }),
]);

const box = NormalizedSlideBox.of({ x: 0.1, y: 0.1, width: 0.5, height: 0.5 });
const plain = SlideSpec.of({ layout: 'TITLE', title: 'Привет' });

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type
function setup(logger?: PinoLogger) {
    const drive = new InMemoryGoogleDrive();
    const slides = new InMemoryGoogleSlides(drive);
    const ledgers = new VerificationLedgers(3);
    const files = new GoogleFilesUseCases(drive, {} as UserFilesPort, catalog, ledgers);
    const storage = new InMemoryWorkspaceStorage();
    const factory = new WorkspaceFactory(
        storage,
        WorkspaceLimits.of({ maxFiles: 5, maxBytes: 1000 }),
    );
    const useCases = new GoogleSlidesUseCases(
        drive,
        slides,
        files,
        catalog,
        factory,
        storage,
        undefined,
        logger,
    );
    const ctx = AgentRunContext.create({ userId: 'u1', threadId: 't1' });
    const putImage = async (name: string): Promise<void> => {
        factory.forRun(ctx);
        await storage.write(
            factory.workspaceIdOf(ctx),
            WorkspaceFileName.of(name),
            Buffer.from('img'),
        );
    };
    return { drive, slides, useCases, ctx, putImage };
}

const bind = (threadId: string, kind: 'spreadsheet' | 'presentation'): ChatBinding =>
    ChatBinding.of({ threadId, userId: 'u1', kind });

describe('GoogleSlidesUseCases create', () => {
    it('без шаблона создаёт пустую презентацию и вставляет слайды по макетам', async () => {
        const { slides, useCases, ctx } = setup();
        const file = await useCases.create(ctx, { title: 'Д', slides: [plain, plain] });
        expect(file.kind).toBe('presentation');
        expect(file.binding?.threadId).toBe('t1');
        const applied = slides.applied[0];
        expect(applied.operations.map((o) => o.type)).toEqual(['insertSlide', 'insertSlide']);
        expect((applied.operations[0] as { position: number }).position).toBe(1);
    });

    it('с шаблоном копирует его, вставляет слайды после исходных и удаляет исходные', async () => {
        const { drive, slides, useCases, ctx } = setup();
        const original = (n: number): SlideSummary => ({
            number: n,
            objectId: `o${String(n)}`,
            layout: 'L',
            text: '',
            hasImages: false,
            hasCharts: false,
        });
        const copy = drive.copyTemplate.bind(drive);
        drive.copyTemplate = async (input) => {
            const file = await copy(input);
            slides.slides.set(file.id, [original(1), original(2)]);
            return file;
        };
        const slide = SlideSpec.of({ layout: { templateLayout: 'Заголовок' }, title: 'Х' });
        const file = await useCases.create(ctx, {
            title: 'Д',
            templateKey: 'corp',
            slides: [slide],
        });
        expect(drive.files.get(file.id)?.templateKey).toBe('corp');
        const ops = slides.applied[0]?.operations ?? [];
        expect(ops).toEqual([
            { type: 'insertSlide', position: 3, slide },
            { type: 'deleteSlide', slideNumber: 1 },
            { type: 'deleteSlide', slideNumber: 1 },
        ]);
    });

    it('пустой список слайдов отклоняется', async () => {
        const { useCases, ctx } = setup();
        await expect(useCases.create(ctx, { title: 'Д', slides: [] })).rejects.toBeInstanceOf(
            InvalidRemoteSpecError,
        );
    });

    it('изображения грузятся временными файлами Drive и удаляются после вставки', async () => {
        const { drive, slides, useCases, ctx, putImage } = setup();
        await putImage('logo.png');
        const slide = SlideSpec.of({
            layout: 'BLANK',
            elements: [{ type: 'image', fileName: 'logo.png', box }],
        });
        await useCases.create(ctx, { title: 'Д', slides: [slide] });
        const temporary = [...drive.files.values()].filter((f) => f.temporary);
        expect(temporary).toHaveLength(1);
        expect(temporary[0]?.deleted).toBe(true);
        expect(slides.applied[0]?.images.get('logo.png')).toMatch(
            /^https:\/\/drive\.test\/image\//,
        );
    });

    it('временные изображения удаляются и при ошибке вставки', async () => {
        const { drive, slides, useCases, ctx, putImage } = setup();
        await putImage('logo.png');
        slides.apply = () => Promise.reject(new Error('boom'));
        const slide = SlideSpec.of({
            layout: 'BLANK',
            elements: [{ type: 'image', fileName: 'logo.png', box }],
        });
        await expect(useCases.create(ctx, { title: 'Д', slides: [slide] })).rejects.toThrow('boom');
        const temporary = [...drive.files.values()].filter((f) => f.temporary);
        expect(temporary).toHaveLength(1);
        expect(temporary[0]?.deleted).toBe(true);
    });

    it('сбой удаления временного изображения логируется и не обрывает вставку', async () => {
        const error = vi.fn();
        const { drive, useCases, ctx, putImage } = setup({ error } as unknown as PinoLogger);
        await putImage('logo.png');
        drive.deleteFile = () => Promise.reject(new Error('503'));
        const slide = SlideSpec.of({
            layout: 'BLANK',
            elements: [{ type: 'image', fileName: 'logo.png', box }],
        });
        await useCases.create(ctx, { title: 'Д', slides: [slide] });
        expect(error).toHaveBeenCalledTimes(1);
        expect(error.mock.calls[0][0]).toHaveProperty('fileId');
    });

    it('отсутствующее изображение даёт ошибку до создания файла', async () => {
        const { drive, useCases, ctx } = setup();
        const slide = SlideSpec.of({
            layout: 'BLANK',
            elements: [{ type: 'image', fileName: 'none.png', box }],
        });
        await expect(useCases.create(ctx, { title: 'Д', slides: [slide] })).rejects.toThrow();
        expect(drive.files.size).toBe(0);
    });

    it('sheetsChart допускает только таблицу этого чата', async () => {
        const { drive, useCases, ctx } = setup();
        const mine = await drive.createEmpty({
            title: 's',
            kind: 'spreadsheet',
            binding: bind('t1', 'spreadsheet'),
        });
        const foreign = await drive.createEmpty({
            title: 's',
            kind: 'spreadsheet',
            binding: bind('t2', 'spreadsheet'),
        });
        const chart = (fileId: string): SlideSpec =>
            SlideSpec.of({
                layout: 'BLANK',
                elements: [{ type: 'sheetsChart', fileId, chartId: 1, box }],
            });
        await expect(
            useCases.create(ctx, { title: 'Д', slides: [chart(mine.id)] }),
        ).resolves.toBeDefined();
        await expect(
            useCases.create(ctx, { title: 'Д', slides: [chart(foreign.id)] }),
        ).rejects.toBeInstanceOf(ForeignRemoteDocumentError);
    });

    it('sheetsChart на не-таблицу отклоняется', async () => {
        const { drive, useCases, ctx } = setup();
        const deck = await drive.createEmpty({
            title: 'p',
            kind: 'presentation',
            binding: bind('t1', 'presentation'),
        });
        const slide = SlideSpec.of({
            layout: 'BLANK',
            elements: [{ type: 'sheetsChart', fileId: deck.id, chartId: 1, box }],
        });
        await expect(useCases.create(ctx, { title: 'Д', slides: [slide] })).rejects.toBeInstanceOf(
            InvalidRemoteSpecError,
        );
        expect(RemoteFileId.of(deck.id)).toBe(deck.id);
    });
});

describe('GoogleSlidesUseCases apply/read', () => {
    it('apply возвращает номера изменённых слайдов', async () => {
        const { slides, useCases, ctx } = setup();
        const file = await useCases.create(ctx, { title: 'Д', slides: [plain] });
        const summary = (n: number): SlideSummary => ({
            number: n,
            objectId: `o${String(n)}`,
            layout: 'L',
            text: '',
            hasImages: false,
            hasCharts: false,
        });
        slides.slides.set(file.id, [summary(1), summary(2), summary(3)]);
        slides.changedSlideIds = ['o3', 'o1'];
        const op: SlideOperation = {
            type: 'replaceText',
            find: 'a',
            replace: 'b',
            matchCase: false,
        };
        const result = await useCases.apply(ctx, file.id, [op]);
        expect(result.changedSlideNumbers).toEqual([1, 3]);
    });

    it('apply и read отклоняют чужую презентацию', async () => {
        const { drive, slides, useCases, ctx } = setup();
        const foreign = await drive.createEmpty({
            title: 'p',
            kind: 'presentation',
            binding: bind('t2', 'presentation'),
        });
        const op: SlideOperation = { type: 'deleteSlide', slideNumber: 1 };
        await expect(useCases.apply(ctx, foreign.id, [op])).rejects.toBeInstanceOf(
            ForeignRemoteDocumentError,
        );
        await expect(useCases.read(ctx, foreign.id)).rejects.toBeInstanceOf(
            ForeignRemoteDocumentError,
        );
        expect(slides.applied).toHaveLength(0);
    });

    it('apply с sheetsChart чужой таблицы отклоняется до вызова Slides', async () => {
        const { drive, slides, useCases, ctx } = setup();
        const deck = await useCases.create(ctx, { title: 'Д', slides: [plain] });
        const foreign = await drive.createEmpty({
            title: 's',
            kind: 'spreadsheet',
            binding: bind('t2', 'spreadsheet'),
        });
        const slide = SlideSpec.of({
            layout: 'BLANK',
            elements: [{ type: 'sheetsChart', fileId: foreign.id, chartId: 1, box }],
        });
        const before = slides.applied.length;
        await expect(
            useCases.apply(ctx, deck.id, [{ type: 'insertSlide', position: 1, slide }]),
        ).rejects.toBeInstanceOf(ForeignRemoteDocumentError);
        expect(slides.applied).toHaveLength(before);
    });

    it('read возвращает слайды своей презентации', async () => {
        const { slides, useCases, ctx } = setup();
        const file = await useCases.create(ctx, { title: 'Д', slides: [plain] });
        slides.slides.set(file.id, [
            {
                number: 1,
                objectId: 'o1',
                layout: 'L',
                text: 'x',
                hasImages: false,
                hasCharts: false,
            },
        ]);
        expect(await useCases.read(ctx, file.id)).toHaveLength(1);
    });
});
