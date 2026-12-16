import { describe, expect, it } from 'vitest';
import { AgentRunContext } from '../../../../shared/agent-capability';
import { ExportPdfUseCase } from '../../application/export-pdf.use-case';
import { InMemoryWorkspaceStorage } from '../../application/test-doubles';
import { VerificationLedgers } from '../../application/verification-ledgers';
import { WorkspaceFactory } from '../../application/workspace-factory';
import {
    PdfExportNotVerifiedError,
    PdfExportUnavailableError,
    UnsupportedExportKindError,
    WorkspaceError,
    WorkspaceErrorCode,
} from '../../domain/errors';
import {
    RenderTimeoutError,
    RenderUnavailableError,
} from '../../domain/ports/document-renderer.port';
import { ContentHash } from '../../domain/verification/content-hash';
import { VerificationReport } from '../../domain/verification/verification-report';
import { WorkspaceFileName } from '../../domain/workspace-file-name';
import { WorkspaceLimits } from '../../domain/workspace-limits';
import { FakeDocumentRenderer } from '../support/verification-doubles';

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type
function setup(limits = WorkspaceLimits.of({ maxFiles: 5, maxBytes: 1000 })) {
    const storage = new InMemoryWorkspaceStorage();
    const factory = new WorkspaceFactory(storage, limits);
    const ledgers = new VerificationLedgers(3);
    const renderer = new FakeDocumentRenderer();
    renderer.result = { pdf: Buffer.from('%PDF-1') };
    const useCase = new ExportPdfUseCase(factory, storage, renderer, ledgers, {
        workDir: '/tmp/w',
    });
    const ctx = AgentRunContext.create({ userId: 'u1', threadId: 't1' });
    const workspace = factory.forRun(ctx);
    const ledger = ledgers.for(ctx);
    const workspaceId = factory.workspaceIdOf(ctx);

    const put = async (name: string, content: string): Promise<void> => {
        const data = Buffer.from(content);
        const file = WorkspaceFileName.of(name);
        if (workspace.has(file)) workspace.resize(file, data.length);
        else workspace.reserve(file, data.length);
        await storage.write(workspaceId, file, data);
    };
    const verify = (name: string, content: string): void => {
        ledger.recordCheck({
            fileName: name,
            hash: ContentHash.of(Buffer.from(content)),
            report: VerificationReport.accepted({ reviewedPages: [1], totalPages: 1 }),
            pageTexts: [],
        });
    };
    const exportPdf = (name: string): ReturnType<ExportPdfUseCase['execute']> =>
        useCase.execute({ workspace, workspaceId, ledger, name });
    return {
        storage,
        renderer,
        ledger,
        workspace,
        workspaceId,
        put,
        verify,
        exportPdf,
        useCase,
        ctx,
    };
}

describe('ExportPdfUseCase', () => {
    it('экспортирует проверенный docx: пишет <имя>.pdf и записывает происхождение', async () => {
        const s = setup();
        await s.put('report.docx', 'docx');
        s.verify('report.docx', 'docx');

        const result = await s.exportPdf('report.docx');

        expect(result).toEqual({ pdfName: 'report.pdf', sizeBytes: 6 });
        expect(s.renderer.calls).toEqual([
            { fileName: 'report.docx', kind: 'document', workDir: '/tmp/w' },
        ]);
        expect(s.workspace.has(WorkspaceFileName.of('report.pdf'))).toBe(true);
        expect(s.storage.dirs.get(s.workspaceId)?.get('report.pdf')?.toString()).toBe('%PDF-1');
        const pdfHash = ContentHash.of(Buffer.from('%PDF-1'));
        expect(s.ledger.isPublishablePdf(pdfHash, ContentHash.of(Buffer.from('docx')))).toBe(true);
    });

    it('экспортирует проверенный pptx', async () => {
        const s = setup();
        await s.put('deck.pptx', 'pptx');
        s.verify('deck.pptx', 'pptx');

        expect(await s.exportPdf('deck.pptx')).toMatchObject({ pdfName: 'deck.pdf' });
        expect(s.renderer.calls[0]?.kind).toBe('presentation');
    });

    it('xlsx и прочие типы отклоняются с перечнем поддерживаемых', async () => {
        const s = setup();
        await s.put('t.xlsx', 'x');
        s.verify('t.xlsx', 'x');

        const error = await s.exportPdf('t.xlsx').catch((e: unknown) => e);
        expect(error).toBeInstanceOf(UnsupportedExportKindError);
        expect((error as Error).message).toContain('docx');
        expect((error as Error).message).toContain('pptx');
        expect(s.renderer.calls).toHaveLength(0);
    });

    it('непроверенный файл: «файл требует проверки», рендера нет', async () => {
        const s = setup();
        await s.put('report.docx', 'docx');

        const error = await s.exportPdf('report.docx').catch((e: unknown) => e);
        expect(error).toBeInstanceOf(PdfExportNotVerifiedError);
        expect((error as Error).message).toMatch(/файл требует проверки/i);
        expect(s.renderer.calls).toHaveLength(0);
    });

    it('файл изменён после проверки: экспорт отклоняется', async () => {
        const s = setup();
        await s.put('report.docx', 'v1');
        s.verify('report.docx', 'v1');
        await s.put('report.docx', 'v2');

        await expect(s.exportPdf('report.docx')).rejects.toBeInstanceOf(PdfExportNotVerifiedError);
    });

    it('отсутствующий файл даёт «не найден»', async () => {
        const s = setup();
        const error = await s.exportPdf('nope.docx').catch((e: unknown) => e);
        expect(error).toBeInstanceOf(WorkspaceError);
        expect((error as WorkspaceError).code).toBe(WorkspaceErrorCode.NotFound);
    });

    it.each([new RenderUnavailableError('нет'), new RenderTimeoutError('долго')])(
        'сбой рендера (%s) даёт «экспорт в PDF сейчас недоступен» и не пишет PDF',
        async (failure) => {
            const s = setup();
            await s.put('report.docx', 'docx');
            s.verify('report.docx', 'docx');
            s.renderer.error = failure;

            const error = await s.exportPdf('report.docx').catch((e: unknown) => e);
            expect(error).toBeInstanceOf(PdfExportUnavailableError);
            expect((error as Error).message).toMatch(/экспорт в PDF сейчас недоступен/);
            expect(s.workspace.has(WorkspaceFileName.of('report.pdf'))).toBe(false);
        },
    );

    it('прочая ошибка рендера пробрасывается как есть', async () => {
        const s = setup();
        await s.put('report.docx', 'docx');
        s.verify('report.docx', 'docx');
        s.renderer.error = new Error('boom');

        await expect(s.exportPdf('report.docx')).rejects.toThrow('boom');
    });

    it('заменяет существующий PDF с тем же именем', async () => {
        const s = setup();
        await s.put('report.docx', 'docx');
        s.verify('report.docx', 'docx');
        await s.put('report.pdf', 'old-old-old-old');

        const result = await s.exportPdf('report.docx');

        expect(result.sizeBytes).toBe(6);
        expect(s.workspace.sizeOf(WorkspaceFileName.of('report.pdf'))).toBe(6);
        expect(s.storage.dirs.get(s.workspaceId)?.get('report.pdf')?.toString()).toBe('%PDF-1');
    });

    it('лимит размера папки: ошибка лимита, PDF не записан, происхождение не сохранено', async () => {
        const s = setup(WorkspaceLimits.of({ maxFiles: 5, maxBytes: 8 }));
        await s.put('r.docx', 'docx');
        s.verify('r.docx', 'docx');

        const error = await s.exportPdf('r.docx').catch((e: unknown) => e);
        expect((error as WorkspaceError).code).toBe(WorkspaceErrorCode.TotalSizeLimit);
        expect(s.workspace.has(WorkspaceFileName.of('r.pdf'))).toBe(false);
        const pdfHash = ContentHash.of(Buffer.from('%PDF-1'));
        expect(s.ledger.isPublishablePdf(pdfHash, ContentHash.of(Buffer.from('docx')))).toBe(false);
    });

    it('сбой записи откатывает учёт папки', async () => {
        const s = setup();
        await s.put('r.docx', 'docx');
        s.verify('r.docx', 'docx');
        s.storage.failNextWrite = true;

        await expect(s.exportPdf('r.docx')).rejects.toThrow('disk failure');
        expect(s.workspace.has(WorkspaceFileName.of('r.pdf'))).toBe(false);
    });

    it('run(ctx, name) берёт папку и журнал запуска', async () => {
        const s = setup();
        await s.put('r.docx', 'docx');
        s.verify('r.docx', 'docx');

        expect(await s.useCase.run(s.ctx, 'r.docx')).toEqual({ pdfName: 'r.pdf', sizeBytes: 6 });
    });
});
