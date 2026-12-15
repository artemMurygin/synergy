/* eslint-disable @typescript-eslint/explicit-function-return-type -- двойники Google API */
import type { SlideSummary } from '../../../domain/ports/google-slides.port';
import { describe, expect, it } from 'vitest';
import { AgentRunContext } from '../../../../../shared/agent-capability';
import { GoogleFilesUseCases } from '../../../application/google/google-files.use-cases';
import { SlideChangeJournal } from '../../../application/google/slide-change-journal';
import { VerificationLedgers } from '../../../application/google/verification-ledgers';
import { VerifyGoogleFileUseCase } from '../../../application/google/verify-google-file.use-case';
import {
    DocumentVerificationRequiredError,
    ForeignRemoteDocumentError,
    RemoteServiceUnavailableError,
} from '../../../domain/errors';
import { ChatBinding } from '../../../domain/google/chat-binding';
import { TemplateCatalog } from '../../../domain/google/document-template';
import type { GoogleFileKind } from '../../../domain/google/google-file-kind';
import { ImageResizerPort } from '../../../domain/ports/image-resizer.port';
import type { UserFilesPort } from '../../../domain/ports/user-files.port';
import { DocumentIssue } from '../../../domain/verification/document-issue';
import {
    FakeDocumentReview,
    FakePageRasterizer,
    InMemoryGoogleDocs,
    InMemoryGoogleDrive,
    InMemoryGoogleSheets,
    InMemoryGoogleSlides,
} from '../../support/google-doubles';

class FakeResizer extends ImageResizerPort {
    calls: { size: number; data: string }[] = [];
    // eslint-disable-next-line @typescript-eslint/require-await
    async toJpeg(data: Buffer, maxSidePx: number): Promise<Buffer> {
        this.calls.push({ size: maxSidePx, data: data.toString() });
        return Buffer.from(`jpg:${data.toString()}`);
    }
}

function setup(settings = { reviewMaxPages: 12, reviewImageMaxSidePx: 800 }) {
    const drive = new InMemoryGoogleDrive();
    const slides = new InMemoryGoogleSlides(drive);
    const sheets = new InMemoryGoogleSheets(drive);
    const docs = new InMemoryGoogleDocs(drive);
    const rasterizer = new FakePageRasterizer();
    const review = new FakeDocumentReview();
    const resizer = new FakeResizer();
    const ledgers = new VerificationLedgers(3);
    const journal = new SlideChangeJournal();
    const files = new GoogleFilesUseCases(
        drive,
        {} as UserFilesPort,
        TemplateCatalog.of([]),
        ledgers,
    );
    const useCase = new VerifyGoogleFileUseCase(
        files,
        drive,
        slides,
        sheets,
        docs,
        rasterizer,
        review,
        resizer,
        ledgers,
        journal,
        settings,
    );
    const ctx = AgentRunContext.create({ userId: 'u1', threadId: 't1' });
    const create = async (kind: GoogleFileKind, threadId = 't1'): Promise<string> => {
        const file = await drive.createEmpty({
            title: 'F',
            kind,
            binding: ChatBinding.of({ threadId, userId: 'u1', kind }),
        });
        return file.id;
    };
    const slide = (n: number, text = 'текст'): SlideSummary => ({
        number: n,
        objectId: `s${String(n)}`,
        layout: 'L',
        text,
        hasImages: false,
        hasCharts: false,
    });
    return {
        drive,
        slides,
        sheets,
        docs,
        rasterizer,
        review,
        resizer,
        ledgers,
        journal,
        useCase,
        ctx,
        create,
        slide,
    };
}

describe('VerifyGoogleFileUseCase', () => {
    it('презентация: миниатюры выбранных слайдов, сжатие, оценка моделью, запись в ledger', async () => {
        const t = setup();
        const id = await t.create('presentation');
        t.slides.slides.set(id, [t.slide(1), t.slide(2)]);
        const text = await t.useCase.execute(t.ctx, id);

        expect(t.slides.thumbnailCalls.map((c) => c.slideObjectId)).toEqual(['s1', 's2']);
        expect(t.resizer.calls.every((c) => c.size === 800)).toBe(true);
        expect(t.review.calls).toEqual([{ kind: 'presentation', pages: [1, 2] }]);
        expect(text).toContain('Проверка пройдена');
        const version = (await t.drive.get(id as never)).version;
        expect(
            t.ledgers.for(t.ctx).assertDeliverable({ fileId: id, currentVersion: version })
                .lastReport.status,
        ).toBe('accepted');
    });

    it('презентация: при превышении лимита берутся последний и изменённые слайды из журнала', async () => {
        const t = setup({ reviewMaxPages: 2, reviewImageMaxSidePx: 800 });
        const id = await t.create('presentation');
        t.slides.slides.set(
            id,
            [1, 2, 3, 4, 5].map((n) => t.slide(n)),
        );
        t.journal.record(t.ctx, id, ['s2']);
        const text = await t.useCase.execute(t.ctx, id);

        expect(t.review.calls[0]?.pages).toEqual([2, 5]);
        expect(text).toContain('всего страниц/слайдов: 5');
    });

    it('презентация: пустой слайд и маркер дают детерминированные замечания', async () => {
        const t = setup();
        const id = await t.create('presentation');
        t.slides.slides.set(id, [t.slide(1, ''), t.slide(2, 'Привет {{name}}')]);
        const text = await t.useCase.execute(t.ctx, id);
        expect(text).toContain('empty_slide');
        expect(text).toContain('{{name}}');
    });

    it('документ: PDF-экспорт -> растеризатор -> оценка выбранных страниц', async () => {
        const t = setup({ reviewMaxPages: 2, reviewImageMaxSidePx: 800 });
        const id = await t.create('document');
        t.rasterizer.totalPages = 4;
        await t.useCase.execute(t.ctx, id);

        expect(t.drive.exportCalls).toEqual([{ id, format: 'pdf', sheetGid: undefined }]);
        expect(t.review.calls).toEqual([{ kind: 'document', pages: [1, 4] }]);
        expect(t.resizer.calls.length).toBe(2);
    });

    it('таблица: ошибки формул находятся по всему файлу с листом и ячейкой', async () => {
        const t = setup();
        const id = await t.create('spreadsheet');
        t.sheets.values.set(id, [{ sheet: 'Итог', sheetId: 0, rows: [['a', '#DIV/0!']] }]);
        const text = await t.useCase.execute(t.ctx, id);
        expect(text).toContain('Итог!B1');
        expect(text).toContain('Найдены замечания');
    });

    it('замечания модели попадают в отчёт', async () => {
        const t = setup();
        const id = await t.create('document');
        t.review.result = {
            status: 'issues',
            issues: [
                DocumentIssue.of({
                    source: 'visual',
                    kind: 'overlap',
                    page: 1,
                    location: null,
                    description: 'наложение',
                }),
            ],
        };
        const text = await t.useCase.execute(t.ctx, id);
        expect(text).toContain('наложение');
    });

    it('ошибка модели даёт visual_skipped и разрешает выдачу', async () => {
        const t = setup();
        const id = await t.create('document');
        t.review.failWith = new Error('модель недоступна');
        const text = await t.useCase.execute(t.ctx, id);
        expect(text).toContain('внешний вид не проверен');
        const entry = t.ledgers.for(t.ctx).assertDeliverable({ fileId: id, currentVersion: 1 });
        expect(entry.lastReport.status).toBe('visual_skipped');
    });

    it('ошибка рендера даёт visual_skipped, детерминированные замечания сохраняются', async () => {
        const t = setup();
        const id = await t.create('spreadsheet');
        t.sheets.values.set(id, [{ sheet: 'S', sheetId: 0, rows: [['#REF!']] }]);
        t.rasterizer.failWith = new Error('render');
        const text = await t.useCase.execute(t.ctx, id);
        expect(text).toContain('внешний вид не проверен');
        expect(text).toContain('S!A1');
        expect(t.review.calls).toEqual([]);
    });

    it('документ: маркер находится по тексту документа, даже если рендер PDF упал', async () => {
        const t = setup();
        const id = await t.create('document');
        t.docs.texts.set(id, 'Уважаемый {{client}}');
        t.rasterizer.failWith = new Error('render');
        const text = await t.useCase.execute(t.ctx, id);
        expect(text).toContain('{{client}}');
        expect(text).toContain('внешний вид не проверен');
    });

    it('документ: маркер находится по тексту страниц PDF без markdown-экспорта', async () => {
        const t = setup();
        const id = await t.create('document');
        t.rasterizer.totalPages = 2;
        t.rasterizer.pageTexts = ['Договор', 'Уважаемый {{client}}'];
        t.docs.readText = () => Promise.reject(new Error('markdown export must not be called'));
        const text = await t.useCase.execute(t.ctx, id);
        expect(text).toContain('{{client}}');
        expect(text).toContain('Найдены замечания');
    });

    it('документ: сбой PDF и markdown-экспорта даёт visual_skipped и разрешает выдачу', async () => {
        const t = setup();
        const id = await t.create('document');
        t.rasterizer.failWith = new Error('render');
        t.docs.readText = () =>
            Promise.reject(new RemoteServiceUnavailableError('Файл слишком велик для экспорта'));
        const text = await t.useCase.execute(t.ctx, id);
        expect(text).toContain('внешний вид не проверен');
        const entry = t.ledgers.for(t.ctx).assertDeliverable({ fileId: id, currentVersion: 1 });
        expect(entry.lastReport.status).toBe('visual_skipped');
    });

    it('сбой чтения содержимого не маскируется под visual_skipped и не засчитывается как проверка', async () => {
        const t = setup();
        const id = await t.create('spreadsheet');
        t.sheets.readAllValues = () => Promise.reject(new Error('503'));
        await expect(t.useCase.execute(t.ctx, id)).rejects.toThrow('503');
        expect(() =>
            t.ledgers.for(t.ctx).assertDeliverable({ fileId: id, currentVersion: 1 }),
        ).toThrow(DocumentVerificationRequiredError);
    });

    it('полноразмерно растеризуются только выбранные для модели страницы', async () => {
        const t = setup({ reviewMaxPages: 2, reviewImageMaxSidePx: 800 });
        const id = await t.create('document');
        t.rasterizer.totalPages = 50;
        await t.useCase.execute(t.ctx, id);
        expect(t.rasterizer.analyzeCalls).toBe(1);
        expect(t.rasterizer.renderCalls).toEqual([[1, 50]]);
    });

    it('результат привязан к текущей version: после правки выдача требует новой проверки', async () => {
        const t = setup();
        const id = await t.create('document');
        await t.useCase.execute(t.ctx, id);
        t.drive.touch(id);
        expect(() =>
            t.ledgers.for(t.ctx).assertDeliverable({ fileId: id, currentVersion: 2 }),
        ).toThrow(DocumentVerificationRequiredError);
    });

    it('чужой файл отклоняется', async () => {
        const t = setup();
        const id = await t.create('document', 'other');
        await expect(t.useCase.execute(t.ctx, id)).rejects.toThrow(ForeignRemoteDocumentError);
    });
});
