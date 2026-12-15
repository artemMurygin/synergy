import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { AgentRunContext } from '../../../../shared/agent-capability';
import { PresentationUseCases, type SlideInput } from '../../application/presentation.use-cases';
import { InMemoryWorkspaceStorage } from '../../application/test-doubles';
import { VerificationLedgers } from '../../application/verification-ledgers';
import { WorkspaceFactory } from '../../application/workspace-factory';
import type { EditOutcome } from '../../domain/edit-outcome';
import {
    EditOperationError,
    PresentationLayoutError,
    VerificationRoundsExhaustedError,
    WorkspaceError,
    WorkspaceErrorCode,
    WorkspaceLimitError,
} from '../../domain/errors';
import { PresentationPort, type PresentationImage } from '../../domain/ports/presentation.port';
import type { PptxEditOperation } from '../../domain/presentation/pptx-edit-operation';
import type { PresentationPlan } from '../../domain/presentation/presentation-plan';
import { PresentationPlanner } from '../../domain/presentation/presentation-planner';
import { PresentationTheme } from '../../domain/presentation/presentation-theme';
import type { PresentationText } from '../../domain/presentation/presentation-text';
import { TextFitter } from '../../domain/presentation/text-fitter';
import { ContentHash } from '../../domain/verification/content-hash';
import { VerificationReport } from '../../domain/verification/verification-report';
import { WorkspaceFileName } from '../../domain/workspace-file-name';
import { WorkspaceLimits } from '../../domain/workspace-limits';
import { SharpImageResizer } from '../../infrastructure/sharp-image-resizer';
import { MonospaceTextMeasure } from '../support/presentation-doubles';

const theme = PresentationTheme.of({
    fontFace: 'Arial',
    text: '222222',
    background: 'FFFFFF',
    accent: '0055AA',
    palette: ['0055AA', 'CC3300', '229944'],
    fontSizes: {
        heading: { minPt: 20, maxPt: 32 },
        body: { minPt: 12, maxPt: 20 },
        table: { minPt: 10, maxPt: 14 },
        metricValue: { minPt: 24, maxPt: 44 },
        caption: { minPt: 10, maxPt: 12 },
    },
});

class FakePresentation extends PresentationPort {
    created: { plan: PresentationPlan; images: ReadonlyMap<string, PresentationImage> }[] = [];
    reads: { file: Buffer; fromSlide: number; maxChars: number }[] = [];
    edits: { file: Buffer; operations: readonly PptxEditOperation[] }[] = [];
    failEditWith: Error | null = null;

    create(input: {
        plan: PresentationPlan;
        theme: PresentationTheme;
        images: ReadonlyMap<string, PresentationImage>;
    }): Promise<Buffer> {
        this.created.push({ plan: input.plan, images: input.images });
        return Promise.resolve(Buffer.from('PPTX-CREATED'));
    }

    read(input: { file: Buffer; fromSlide: number; maxChars: number }): Promise<PresentationText> {
        this.reads.push(input);
        return Promise.resolve({ totalSlides: 3, slides: [], skippedImages: 0 });
    }

    edit(input: {
        file: Buffer;
        operations: readonly PptxEditOperation[];
    }): Promise<{ file: Buffer; outcome: EditOutcome }> {
        this.edits.push(input);
        if (this.failEditWith !== null) return Promise.reject(this.failEditWith);
        return Promise.resolve({
            file: Buffer.from('PPTX-EDITED-LONGER'),
            outcome: { applied: input.operations.length, replacements: 0, warnings: [] },
        });
    }
}

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type
function setup(limits = WorkspaceLimits.of({ maxFiles: 5, maxBytes: 1_000_000 })) {
    const storage = new InMemoryWorkspaceStorage();
    const factory = new WorkspaceFactory(storage, limits);
    const presentation = new FakePresentation();
    const ledgers = new VerificationLedgers(1);
    const useCases = new PresentationUseCases(
        factory,
        storage,
        presentation,
        new SharpImageResizer(),
        new PresentationPlanner(new TextFitter(new MonospaceTextMeasure())),
        ledgers,
        { theme, readMaxChars: 5000 },
    );
    const ctx = AgentRunContext.create({ userId: 'u1', threadId: 't1' });

    const put = async (name: string, content: Buffer | string): Promise<void> => {
        const data = Buffer.from(content);
        const file = WorkspaceFileName.of(name);
        const workspace = factory.forRun(ctx);
        if (workspace.has(file)) workspace.release(file);
        workspace.reserve(file, data.length);
        await storage.write(factory.workspaceIdOf(ctx), file, data);
    };
    const stored = (name: string): Buffer | undefined =>
        storage.dirs.get(factory.workspaceIdOf(ctx))?.get(name);
    const exhaust = (fileName: string): void => {
        ledgers.for(ctx).recordCheck({
            fileName,
            hash: ContentHash.of(Buffer.from('x')),
            report: VerificationReport.accepted({ reviewedPages: [1], totalPages: 1 }),
            pageTexts: [],
        });
    };
    return { useCases, presentation, ctx, factory, storage, put, stored, exhaust };
}

const slideWith = (text = 'Текст'): SlideInput => ({
    template: 'content',
    elements: [
        { kind: 'heading', text },
        { kind: 'text', paragraphs: ['Содержимое слайда'] },
    ],
});

const png = (width: number, height: number): Promise<Buffer> =>
    sharp({ create: { width, height, channels: 3, background: { r: 1, g: 2, b: 3 } } })
        .png()
        .toBuffer();

const errorOf = async (promise: Promise<unknown>): Promise<unknown> =>
    promise.catch((e: unknown) => e);

describe('PresentationUseCases', () => {
    describe('create', () => {
        it('планирует слайды с темой из настроек и записывает pptx в рабочую папку', async () => {
            const { useCases, presentation, ctx, factory, stored } = setup();

            const result = await useCases.create(ctx, {
                name: 'deck.pptx',
                slides: [slideWith('Один'), slideWith('Два')],
            });

            expect(result).toEqual({ name: 'deck.pptx', slides: 2, sizeBytes: 12 });
            expect(presentation.created[0]?.plan.slides).toHaveLength(2);
            expect(stored('deck.pptx')?.toString()).toBe('PPTX-CREATED');
            expect(factory.forRun(ctx).totalBytes()).toBe(12);
        });

        it('имя должно оканчиваться на .pptx', async () => {
            const { useCases, ctx, presentation } = setup();

            const error = await errorOf(
                useCases.create(ctx, { name: 'deck.docx', slides: [slideWith()] }),
            );

            expect(error).toBeInstanceOf(WorkspaceError);
            expect((error as WorkspaceError).code).toBe(WorkspaceErrorCode.NotPptx);
            expect(presentation.created).toHaveLength(0);
        });

        it('читает изображение из рабочей папки и передаёт размеры планировщику', async () => {
            const { useCases, presentation, ctx, put } = setup();
            await put('logo.png', await png(400, 200));

            await useCases.create(ctx, {
                name: 'deck.pptx',
                slides: [
                    {
                        template: 'image',
                        elements: [
                            { kind: 'heading', text: 'Логотип' },
                            { kind: 'image', fileName: 'logo.png' },
                        ],
                    },
                ],
            });

            const image = presentation.created[0]?.images.get('logo.png');
            expect(image?.mediaType).toBe('image/png');
            expect(image?.data.length).toBeGreaterThan(0);
        });

        it('изображения нет в папке: «файл не найден», ничего не записано', async () => {
            const { useCases, ctx, presentation, factory } = setup();

            const error = await errorOf(
                useCases.create(ctx, {
                    name: 'deck.pptx',
                    slides: [
                        {
                            template: 'image',
                            elements: [
                                { kind: 'heading', text: 'Т' },
                                { kind: 'image', fileName: 'missing.png' },
                            ],
                        },
                    ],
                }),
            );

            expect(error).toBeInstanceOf(WorkspaceError);
            expect((error as WorkspaceError).code).toBe(WorkspaceErrorCode.NotFound);
            expect((error as WorkspaceError).message).toContain('не найден');
            expect(presentation.created).toHaveLength(0);
            expect(factory.forRun(ctx).list()).toEqual([]);
        });

        it('изображение не png и не jpeg: ошибка', async () => {
            const { useCases, ctx, put } = setup();
            await put(
                'anim.gif',
                await sharp(await png(10, 10))
                    .gif()
                    .toBuffer(),
            );

            const error = await errorOf(
                useCases.create(ctx, {
                    name: 'deck.pptx',
                    slides: [
                        {
                            template: 'image',
                            elements: [
                                { kind: 'heading', text: 'Т' },
                                { kind: 'image', fileName: 'anim.gif' },
                            ],
                        },
                    ],
                }),
            );

            expect(error).toBeInstanceOf(WorkspaceError);
            expect((error as WorkspaceError).code).toBe(WorkspaceErrorCode.UnsupportedKind);
            expect((error as WorkspaceError).message).toContain('png');
        });

        it('файл вместо изображения: ошибка, не падение', async () => {
            const { useCases, ctx, put } = setup();
            await put('fake.png', 'not an image');

            const error = await errorOf(
                useCases.create(ctx, {
                    name: 'deck.pptx',
                    slides: [
                        {
                            template: 'image',
                            elements: [
                                { kind: 'heading', text: 'Т' },
                                { kind: 'image', fileName: 'fake.png' },
                            ],
                        },
                    ],
                }),
            );

            expect(error).toBeInstanceOf(WorkspaceError);
            expect((error as WorkspaceError).code).toBe(WorkspaceErrorCode.UnsupportedKind);
        });

        it('ошибка раскладки (слайд без элементов) не оставляет файла', async () => {
            const { useCases, ctx, factory } = setup();

            const error = await errorOf(useCases.create(ctx, { name: 'deck.pptx', slides: [] }));

            expect(error).toBeInstanceOf(PresentationLayoutError);
            expect(factory.forRun(ctx).list()).toEqual([]);
        });

        it('соблюдает лимиты папки: превышение числа файлов', async () => {
            const { useCases, ctx, factory } = setup(
                WorkspaceLimits.of({ maxFiles: 1, maxBytes: 1_000_000 }),
            );
            await useCases.create(ctx, { name: 'a.pptx', slides: [slideWith()] });

            const error = await errorOf(
                useCases.create(ctx, { name: 'b.pptx', slides: [slideWith()] }),
            );

            expect(error).toBeInstanceOf(WorkspaceLimitError);
            expect(
                factory
                    .forRun(ctx)
                    .list()
                    .map((f) => f.name),
            ).toEqual(['a.pptx']);
        });

        it('соблюдает лимиты папки: превышение размера', async () => {
            const { useCases, ctx } = setup(WorkspaceLimits.of({ maxFiles: 5, maxBytes: 5 }));

            const error = await errorOf(
                useCases.create(ctx, { name: 'a.pptx', slides: [slideWith()] }),
            );

            expect((error as WorkspaceError).code).toBe(WorkspaceErrorCode.TotalSizeLimit);
        });

        it('после исчерпания кругов проверки пересоздание запрещено', async () => {
            const { useCases, ctx, exhaust } = setup();
            await useCases.create(ctx, { name: 'deck.pptx', slides: [slideWith()] });
            exhaust('deck.pptx');

            const error = await errorOf(
                useCases.create(ctx, { name: 'deck.pptx', slides: [slideWith()] }),
            );

            expect(error).toBeInstanceOf(VerificationRoundsExhaustedError);
        });
    });

    describe('read', () => {
        it('читает слайды с первого и с лимитом объёма из настроек', async () => {
            const { useCases, presentation, ctx, put } = setup();
            await put('deck.pptx', 'PPTX');

            const result = await useCases.read(ctx, { name: 'deck.pptx' });

            expect(result.totalSlides).toBe(3);
            expect(presentation.reads[0]).toMatchObject({ fromSlide: 1, maxChars: 5000 });
            expect(presentation.reads[0]?.file.toString()).toBe('PPTX');
        });

        it('передаёт fromSlide', async () => {
            const { useCases, presentation, ctx, put } = setup();
            await put('deck.pptx', 'PPTX');

            await useCases.read(ctx, { name: 'deck.pptx', fromSlide: 4 });

            expect(presentation.reads[0]?.fromSlide).toBe(4);
        });

        it('нет файла — NOT_FOUND, не pptx — NOT_PPTX', async () => {
            const { useCases, ctx, put } = setup();
            await put('a.docx', 'x');

            const missing = await errorOf(useCases.read(ctx, { name: 'nope.pptx' }));
            const wrong = await errorOf(useCases.read(ctx, { name: 'a.docx' }));

            expect((missing as WorkspaceError).code).toBe(WorkspaceErrorCode.NotFound);
            expect((wrong as WorkspaceError).code).toBe(WorkspaceErrorCode.NotPptx);
        });
    });

    describe('edit', () => {
        const operations = [{ type: 'delete_slide' as const, slide: 2 }];

        it('применяет правку и записывает результат на место с учётом размера', async () => {
            const { useCases, presentation, ctx, put, stored, factory } = setup();
            await put('deck.pptx', 'PPTX');

            const outcome = await useCases.edit(ctx, { name: 'deck.pptx', operations });

            expect(outcome).toEqual({ applied: 1, replacements: 0, warnings: [] });
            expect(presentation.edits[0]?.file.toString()).toBe('PPTX');
            expect(stored('deck.pptx')?.toString()).toBe('PPTX-EDITED-LONGER');
            expect(factory.forRun(ctx).totalBytes()).toBe(18);
            expect(factory.forRun(ctx).list()).toHaveLength(1);
        });

        it('ошибка операции: файл не меняется', async () => {
            const { useCases, presentation, ctx, put, stored } = setup();
            await put('deck.pptx', 'PPTX');
            presentation.failEditWith = new EditOperationError(1, 'слайда 2 нет');

            const error = await errorOf(useCases.edit(ctx, { name: 'deck.pptx', operations }));

            expect(error).toBeInstanceOf(EditOperationError);
            expect(stored('deck.pptx')?.toString()).toBe('PPTX');
        });

        it('невалидная пачка отклоняется до обращения к файлу', async () => {
            const { useCases, presentation, ctx, put } = setup();
            await put('deck.pptx', 'PPTX');

            const error = await errorOf(useCases.edit(ctx, { name: 'deck.pptx', operations: [] }));

            expect(error).toBeInstanceOf(EditOperationError);
            expect(presentation.edits).toHaveLength(0);
        });

        it('нет файла — NOT_FOUND, не pptx — NOT_PPTX', async () => {
            const { useCases, ctx, put } = setup();
            await put('a.docx', 'x');

            const missing = await errorOf(useCases.edit(ctx, { name: 'nope.pptx', operations }));
            const wrong = await errorOf(useCases.edit(ctx, { name: 'a.docx', operations }));

            expect((missing as WorkspaceError).code).toBe(WorkspaceErrorCode.NotFound);
            expect((wrong as WorkspaceError).code).toBe(WorkspaceErrorCode.NotPptx);
        });

        it('после исчерпания кругов проверки правка запрещена', async () => {
            const { useCases, presentation, ctx, put, exhaust } = setup();
            await put('deck.pptx', 'PPTX');
            exhaust('deck.pptx');

            const error = await errorOf(useCases.edit(ctx, { name: 'deck.pptx', operations }));

            expect(error).toBeInstanceOf(VerificationRoundsExhaustedError);
            expect(presentation.edits).toHaveLength(0);
        });
    });
});
