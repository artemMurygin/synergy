import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import type { PinoLogger } from 'nestjs-pino';
import { AgentRunContext } from '../../../../shared/agent-capability';
import { ExcelJsSpreadsheet } from '../../infrastructure/exceljs-spreadsheet';
import { InMemoryWorkspaceStorage } from '../../application/test-doubles';
import { VerificationLedgers } from '../../application/verification-ledgers';
import { VerifyOfficeFileUseCase } from '../../application/verify-office-file.use-case';
import { WorkspaceFactory } from '../../application/workspace-factory';
import {
    DocumentReviewUnavailableError,
    VerificationInternalError,
    WorkspaceError,
    WorkspaceErrorCode,
} from '../../domain/errors';
import {
    RenderTimeoutError,
    RenderUnavailableError,
} from '../../domain/ports/document-renderer.port';
import { FontAvailability } from '../../domain/brand/font-availability';
import { ContentHash } from '../../domain/verification/content-hash';
import { DesignAssessment } from '../../domain/verification/design-assessment';
import { OoxmlStructureIssue, DocumentIssue } from '../../domain/verification/document-issue';
import { WorkspaceFileName } from '../../domain/workspace-file-name';
import { WorkspaceLimits } from '../../domain/workspace-limits';
import {
    FakeDocumentRenderer,
    FakeDocumentReview,
    FakeImageResizer,
    FakeOoxmlValidator,
    FakePageRasterizer,
} from '../support/verification-doubles';

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type
async function setup(
    options: {
        fileName?: string;
        data?: Buffer;
        maxPages?: number;
        maxRounds?: number;
        fonts?: FontAvailability;
    } = {},
) {
    const fileName = options.fileName ?? 'report.docx';
    const data = options.data ?? Buffer.from('FILE');
    const storage = new InMemoryWorkspaceStorage();
    const factory = new WorkspaceFactory(
        storage,
        WorkspaceLimits.of({ maxFiles: 5, maxBytes: 1e6 }),
    );
    const ctx = AgentRunContext.create({ userId: 'u1', threadId: 't1' });
    const name = WorkspaceFileName.of(fileName);
    factory.forRun(ctx).reserve(name, data.length);
    await storage.write(factory.workspaceIdOf(ctx), name, data);
    const renderer = new FakeDocumentRenderer();
    const rasterizer = new FakePageRasterizer();
    const review = new FakeDocumentReview();
    const resizer = new FakeImageResizer();
    const validator = new FakeOoxmlValidator();
    const logged: { obj: unknown; msg: unknown }[] = [];
    const logger = {
        warn: (obj: unknown, msg: unknown): void => void logged.push({ obj, msg }),
        error: (obj: unknown, msg: unknown): void => void logged.push({ obj, msg }),
    } as unknown as PinoLogger;
    const ledgers = new VerificationLedgers(options.maxRounds ?? 3);
    const useCase = new VerifyOfficeFileUseCase(
        factory,
        storage,
        renderer,
        rasterizer,
        review,
        resizer,
        ledgers,
        new ExcelJsSpreadsheet(),
        validator,
        { check: () => Promise.resolve(options.fonts ?? FontAvailability.installed()) },
        ['Onest', 'Raleway'],
        {
            reviewMaxPages: options.maxPages ?? 12,
            reviewImageMaxSidePx: 800,
            workDir: '/tmp/work',
            reviewDesignMinScore: 4,
            rubric: 'КРИТЕРИИ',
        },
        logger,
    );
    return {
        useCase,
        ctx,
        storage,
        factory,
        renderer,
        rasterizer,
        review,
        resizer,
        ledgers,
        validator,
        logged,
        data,
        fileName,
    };
}

const visualIssue = DocumentIssue.of({
    source: 'visual',
    kind: 'clipping',
    page: 1,
    location: null,
    description: 'обрезка',
});

async function docxWithFont(family: string): Promise<Buffer> {
    const zip = new JSZip();
    zip.file(
        'word/document.xml',
        `<w:document xmlns:w="w"><w:body><w:p><w:r><w:rPr><w:rFonts w:ascii="${family}" w:hAnsi="${family}"/></w:rPr><w:t>x</w:t></w:r></w:p></w:body></w:document>`,
    );
    return zip.generateAsync({ type: 'nodebuffer' });
}

async function pptxWithFont(family: string): Promise<Buffer> {
    const zip = new JSZip();
    zip.file(
        'ppt/slides/slide1.xml',
        `<p:sld xmlns:a="a" xmlns:p="p"><a:r><a:rPr><a:latin typeface="${family}"/></a:rPr><a:t>x</a:t></a:r></p:sld>`,
    );
    return zip.generateAsync({ type: 'nodebuffer' });
}

async function xlsxWithFont(family: string): Promise<Buffer> {
    const zip = new JSZip();
    zip.file(
        'xl/styles.xml',
        `<styleSheet><fonts count="1"><font><name val="${family}"/></font></fonts></styleSheet>`,
    );
    return zip.generateAsync({ type: 'nodebuffer' });
}

async function xlsxWithError(): Promise<Buffer> {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Итог');
    ws.getCell('A1').value = 'ok';
    ws.getCell('B2').value = { formula: '1/0', result: { error: '#DIV/0!' } };
    return Buffer.from(await wb.xlsx.writeBuffer());
}

describe('VerifyOfficeFileUseCase', () => {
    it('отклоняет файл не xlsx/docx/pptx ошибкой для агента', async () => {
        const s = await setup({ fileName: 'notes.txt' });
        const error = await s.useCase.execute(s.ctx, 'notes.txt').catch((e: unknown) => e);
        expect(error).toBeInstanceOf(WorkspaceError);
        expect((error as WorkspaceError).code).toBe(WorkspaceErrorCode.InvalidSpec);
        expect(s.renderer.calls).toHaveLength(0);
    });

    it('принимает чистый документ и записывает проверку с хэшем содержимого', async () => {
        const s = await setup();
        s.rasterizer.setTexts(['Привет', 'Мир']);

        const text = await s.useCase.execute(s.ctx, s.fileName);

        expect(text).toContain('Проверка пройдена');
        expect(text).toContain('Оценены страницы: 1, 2; всего страниц/слайдов: 2');
        expect(s.renderer.calls[0]).toMatchObject({
            fileName: s.fileName,
            kind: 'document',
            workDir: '/tmp/work',
        });
        expect(s.review.calls).toEqual([{ kind: 'document', pages: [1, 2] }]);
        expect(s.resizer.sides).toEqual([800, 800]);
        expect(
            s.ledgers
                .for(s.ctx)
                .assertPublishable({ fileName: s.fileName, hash: ContentHash.of(s.data) }),
        ).not.toBeNull();
    });

    it('при лимите страниц оценивает первые, последнюю и изменённые с прошлой проверки', async () => {
        const s = await setup({ maxPages: 3 });
        const texts = ['a', 'b', 'c', 'd', 'e', 'f'];
        s.rasterizer.setTexts(texts);
        const first = await s.useCase.execute(s.ctx, s.fileName);
        expect(first).toContain('Оценены страницы: 1, 2, 6; всего страниц/слайдов: 6');

        s.rasterizer.setTexts(['a', 'b', 'c', 'X', 'e', 'f']);
        const second = await s.useCase.execute(s.ctx, s.fileName);
        expect(second).toContain('Оценены страницы: 1, 4, 6; всего страниц/слайдов: 6');
    });

    it('детерминированные проверки идут по всему файлу, а не только по выбранным страницам', async () => {
        const s = await setup({ maxPages: 1 });
        s.rasterizer.setTexts(['ok', 'ok', 'остался {{name}}']);
        s.rasterizer.pages[1] = { page: 2, text: '', blank: true };

        const text = await s.useCase.execute(s.ctx, s.fileName);

        expect(text).toContain('{{name}}');
        expect(text).toContain('страница пуста');
        expect(text).toContain('Оценены страницы: 3; всего страниц/слайдов: 3');
    });

    it('для xlsx берёт ошибки формул из пересчитанной копии с листом и ячейкой', async () => {
        const s = await setup({ fileName: 'book.xlsx' });
        s.renderer.result = { pdf: Buffer.from('PDF'), recalculatedXlsx: await xlsxWithError() };
        s.rasterizer.setTexts(['таблица']);

        const text = await s.useCase.execute(s.ctx, 'book.xlsx');

        expect(text).toContain('Итог!B2');
        expect(text).toContain('#DIV/0!');
        expect(s.review.calls[0]?.kind).toBe('spreadsheet');
    });

    it('замечания модели попадают в отчёт', async () => {
        const s = await setup();
        s.rasterizer.setTexts(['a']);
        s.review.issues = [visualIssue];

        const text = await s.useCase.execute(s.ctx, s.fileName);

        expect(text).toContain('Найдены замечания');
        expect(text).toContain('обрезка');
    });

    it.each([
        ['RenderUnavailableError', new RenderUnavailableError('soffice не найден')],
        ['RenderTimeoutError', new RenderTimeoutError('таймаут рендера')],
    ])(
        '%s: визуальная оценка не выполнена с причиной, файл помечен проверенным',
        async (_n, error) => {
            const s = await setup();
            s.renderer.error = error;

            const text = await s.useCase.execute(s.ctx, s.fileName);

            expect(text).toContain('Визуальная оценка не выполнена');
            expect(text).toContain(error.message);
            expect(s.review.calls).toHaveLength(0);
            expect(
                s.ledgers
                    .for(s.ctx)
                    .assertPublishable({ fileName: s.fileName, hash: ContentHash.of(s.data) }),
            ).not.toBeNull();
        },
    );

    it('сбой разбора PDF: оценка не выполнена, публикация разрешена', async () => {
        const s = await setup();
        s.rasterizer.analyzeError = new Error('InvalidPDFException');

        const text = await s.useCase.execute(s.ctx, s.fileName);

        expect(text).toContain('Визуальная оценка не выполнена');
        expect(
            s.ledgers
                .for(s.ctx)
                .assertPublishable({ fileName: s.fileName, hash: ContentHash.of(s.data) }),
        ).not.toBeNull();
    });

    it('сбой разбора PDF не теряет проверки ячеек пересчитанной книги', async () => {
        const s = await setup({ fileName: 'book.xlsx' });
        s.renderer.result = { pdf: Buffer.from('PDF'), recalculatedXlsx: await xlsxWithError() };
        s.rasterizer.analyzeError = new Error('InvalidPDFException');

        const text = await s.useCase.execute(s.ctx, 'book.xlsx');

        expect(text).toContain('Визуальная оценка не выполнена');
        expect(text).toContain('Итог!B2');
    });

    it('сбой чтения ячеек не теряет проверки страниц PDF', async () => {
        const s = await setup({ fileName: 'book.xlsx' });
        s.renderer.result = {
            pdf: Buffer.from('PDF'),
            recalculatedXlsx: Buffer.from('не книга'),
        };
        s.rasterizer.setTexts(['остался {{name}}']);

        const text = await s.useCase.execute(s.ctx, 'book.xlsx');

        expect(text).toContain('{{name}}');
        expect(text).toContain('ячейки');
    });

    it.each([
        [
            'растеризация страниц',
            (s: Awaited<ReturnType<typeof setup>>) =>
                (s.rasterizer.renderError = new Error('render failed secret')),
        ],
        [
            'сжатие изображения',
            (s: Awaited<ReturnType<typeof setup>>) =>
                (s.resizer.error = new Error('sharp failed secret')),
        ],
        [
            'программная ошибка модели',
            (s: Awaited<ReturnType<typeof setup>>) =>
                (s.review.error = new TypeError('secret is undefined')),
        ],
        [
            'ошибка проверки структуры',
            (s: Awaited<ReturnType<typeof setup>>) =>
                (s.validator.error = new Error('validator bug secret')),
        ],
    ])(
        'непредвиденная ошибка (%s): VerificationInternalError, лог, журнал не записан',
        async (_n, fail) => {
            const s = await setup();
            s.rasterizer.setTexts(['a']);
            fail(s);

            const error = await s.useCase.execute(s.ctx, s.fileName).catch((e: unknown) => e);

            expect(error).toBeInstanceOf(VerificationInternalError);
            expect((error as Error).message).toBe(
                'проверка не выполнена из-за внутренней ошибки, повторите позже',
            );
            expect((error as Error).message).not.toContain('secret');
            expect(s.logged).toHaveLength(1);
            expect(s.logged[0]?.obj).toMatchObject({ fileName: s.fileName });
            expect((s.logged[0]?.obj as { err: Error }).err.message).toContain('secret');
            expect(() =>
                s.ledgers
                    .for(s.ctx)
                    .assertPublishable({ fileName: s.fileName, hash: ContentHash.of(s.data) }),
            ).toThrow(/требует проверки/);
        },
    );

    it('дефект структуры: «файл повреждён», рендер не выполняется, публикация отклоняется', async () => {
        const s = await setup();
        s.validator.issues = [OoxmlStructureIssue.of('нет части word/document.xml')];

        const text = await s.useCase.execute(s.ctx, s.fileName);

        expect(text).toContain('Найдены замечания');
        expect(text).toContain('файл повреждён: нет части word/document.xml');
        expect(s.renderer.calls).toHaveLength(0);
        expect(s.review.calls).toHaveLength(0);
        expect(s.validator.calls).toEqual(['document']);
        expect(() =>
            s.ledgers
                .for(s.ctx)
                .assertPublishable({ fileName: s.fileName, hash: ContentHash.of(s.data) }),
        ).toThrow(/файл повреждён/);
    });

    it('оценка ниже порога без дефектов: «есть замечания по оформлению» с оценками и рекомендациями', async () => {
        const s = await setup();
        s.rasterizer.setTexts(['a']);
        s.review.design = DesignAssessment.of({
            scores: {
                hierarchy: 5,
                readability: 3,
                spacing: 5,
                consistency: 5,
                expressiveness: 5,
                fitness: 5,
            },
            recommendations: [
                DocumentIssue.of({
                    source: 'visual',
                    kind: 'design',
                    page: 1,
                    location: null,
                    description: 'увеличь кегль',
                }),
            ],
        });

        const text = await s.useCase.execute(s.ctx, s.fileName);

        expect(text).toContain('Есть замечания по оформлению');
        expect(text).toContain('readability');
        expect(text).toContain('увеличь кегль');
    });

    it('оценка равна порогу: принято; критерии передаются модели', async () => {
        const s = await setup();
        s.rasterizer.setTexts(['a']);
        s.review.design = DesignAssessment.of({
            scores: {
                hierarchy: 4,
                readability: 5,
                spacing: 5,
                consistency: 5,
                expressiveness: 5,
                fitness: 5,
            },
            recommendations: [],
        });

        const text = await s.useCase.execute(s.ctx, s.fileName);

        expect(text).toContain('Проверка пройдена');
        expect(s.review.rubrics).toEqual(['КРИТЕРИИ']);
    });

    it('дефекты и низкая оценка вместе: статус «замечания» (дефекты важнее)', async () => {
        const s = await setup();
        s.rasterizer.setTexts(['a']);
        s.review.issues = [visualIssue];
        s.review.design = DesignAssessment.of({
            scores: {
                hierarchy: 1,
                readability: 1,
                spacing: 1,
                consistency: 1,
                expressiveness: 1,
                fitness: 1,
            },
            recommendations: [],
        });

        const text = await s.useCase.execute(s.ctx, s.fileName);

        expect(text).toContain('Найдены замечания');
        expect(text).not.toContain('Есть замечания по оформлению');
    });

    it('ошибка модели: визуальная оценка не выполнена, детерминированные замечания сохраняются', async () => {
        const s = await setup();
        s.rasterizer.setTexts(['{{x}}']);
        s.review.error = new DocumentReviewUnavailableError('модель недоступна');

        const text = await s.useCase.execute(s.ctx, s.fileName);

        expect(text).toContain('Визуальная оценка не выполнена');
        expect(text).toContain('модель недоступна');
        expect(text).toContain('{{x}}');
    });

    it('ошибка чтения файла: ошибка инструмента, файл остаётся непроверенным', async () => {
        const s = await setup();
        s.storage.dirs.clear();

        await expect(s.useCase.execute(s.ctx, s.fileName)).rejects.toBeInstanceOf(WorkspaceError);
        expect(() =>
            s.ledgers
                .for(s.ctx)
                .assertPublishable({ fileName: s.fileName, hash: ContentHash.of(s.data) }),
        ).toThrow(/требует проверки/);
    });

    it('файла нет в рабочей папке: ошибка «не найден»', async () => {
        const s = await setup();
        const error = await s.useCase.execute(s.ctx, 'other.docx').catch((e: unknown) => e);
        expect((error as WorkspaceError).code).toBe(WorkspaceErrorCode.NotFound);
    });

    it('считает хэш по содержимому до рендера: правка после проверки требует новой проверки', async () => {
        const s = await setup();
        s.rasterizer.setTexts(['a']);
        await s.useCase.execute(s.ctx, s.fileName);
        expect(() =>
            s.ledgers.for(s.ctx).assertPublishable({
                fileName: s.fileName,
                hash: ContentHash.of(Buffer.from('CHANGED')),
            }),
        ).toThrow(/требует проверки/);
    });

    describe('фирменные шрифты', () => {
        const defect = (family: string): string =>
            `фирменный шрифт ${family} не установлен на сервере, отрисовка неточна`;

        it.each([
            ['docx', 'report.docx', docxWithFont],
            ['pptx', 'deck.pptx', pptxWithFont],
            ['xlsx', 'book.xlsx', xlsxWithFont],
        ])('%s: при missing и использовании семейства добавляет дефект', async (_k, name, make) => {
            const s = await setup({
                fileName: name,
                data: await make('Onest SemiBold'),
                fonts: FontAvailability.missing(['Onest']),
            });
            s.rasterizer.setTexts(['a']);

            const text = await s.useCase.execute(s.ctx, name);

            expect(text).toContain(defect('Onest'));
            expect(text).toContain('Найдены замечания');
        });

        it('при missing, но без использования семейства файла дефекта нет', async () => {
            const s = await setup({
                data: await docxWithFont('Arial'),
                fonts: FontAvailability.missing(['Onest']),
            });
            s.rasterizer.setTexts(['a']);

            expect(await s.useCase.execute(s.ctx, s.fileName)).not.toContain('фирменный шрифт');
        });

        it('при unknown дефекта нет', async () => {
            const s = await setup({
                data: await docxWithFont('Onest'),
                fonts: FontAvailability.unknown(),
            });
            s.rasterizer.setTexts(['a']);

            expect(await s.useCase.execute(s.ctx, s.fileName)).not.toContain('фирменный шрифт');
        });

        it('при installed дефекта нет', async () => {
            const s = await setup({ data: await docxWithFont('Onest') });
            s.rasterizer.setTexts(['a']);

            expect(await s.useCase.execute(s.ctx, s.fileName)).not.toContain('фирменный шрифт');
        });
    });
});
