import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { AgentRunContext } from '../../../../shared/agent-capability';
import { ExcelJsSpreadsheet } from '../../infrastructure/exceljs-spreadsheet';
import { InMemoryWorkspaceStorage } from '../../application/test-doubles';
import { VerificationLedgers } from '../../application/verification-ledgers';
import { VerifyOfficeFileUseCase } from '../../application/verify-office-file.use-case';
import { WorkspaceFactory } from '../../application/workspace-factory';
import {
    DocumentReviewUnavailableError,
    WorkspaceError,
    WorkspaceErrorCode,
} from '../../domain/errors';
import {
    RenderTimeoutError,
    RenderUnavailableError,
} from '../../domain/ports/document-renderer.port';
import { ContentHash } from '../../domain/verification/content-hash';
import { DocumentIssue } from '../../domain/verification/document-issue';
import { WorkspaceFileName } from '../../domain/workspace-file-name';
import { WorkspaceLimits } from '../../domain/workspace-limits';
import {
    FakeDocumentRenderer,
    FakeDocumentReview,
    FakeImageResizer,
    FakePageRasterizer,
} from '../support/verification-doubles';

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type
async function setup(
    options: { fileName?: string; data?: Buffer; maxPages?: number; maxRounds?: number } = {},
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
        { reviewMaxPages: options.maxPages ?? 12, reviewImageMaxSidePx: 800, workDir: '/tmp/work' },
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

    it.each([
        [
            'разбор PDF',
            (s: Awaited<ReturnType<typeof setup>>) =>
                (s.rasterizer.analyzeError = new Error('InvalidPDFException')),
        ],
        [
            'растеризация страниц',
            (s: Awaited<ReturnType<typeof setup>>) =>
                (s.rasterizer.renderError = new Error('render failed')),
        ],
        [
            'сжатие изображения',
            (s: Awaited<ReturnType<typeof setup>>) => (s.resizer.error = new Error('sharp failed')),
        ],
    ])(
        'сбой получения изображений (%s): визуальная оценка не выполнена, публикация разрешена',
        async (_n, fail) => {
            const s = await setup();
            s.rasterizer.setTexts(['a']);
            fail(s);

            const text = await s.useCase.execute(s.ctx, s.fileName);

            expect(text).toContain('Визуальная оценка не выполнена');
            expect(
                s.ledgers
                    .for(s.ctx)
                    .assertPublishable({ fileName: s.fileName, hash: ContentHash.of(s.data) }),
            ).not.toBeNull();
        },
    );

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
});
