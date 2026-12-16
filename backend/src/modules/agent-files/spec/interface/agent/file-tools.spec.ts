import type { PinoLogger } from 'nestjs-pino';
import { describe, expect, it, vi, type Mock } from 'vitest';
import { AgentRunContext, AttachmentRef } from '../../../../../shared/agent-capability';
import { ImageDescription } from '../../../domain/image-description';
import {
    DocumentVerificationRequiredError,
    EditOperationError,
    PdfExportUnavailableError,
    VerificationInternalError,
    WorkspaceError,
    WorkspaceErrorCode,
} from '../../../domain/errors';
import { ScriptExecutionLimits } from '../../../domain/script-execution-limits';
import { ScriptResult } from '../../../domain/script-result';
import * as fileTools from '../../../interface/agent/file-tools';
import { createFileTools, type FileToolsDeps } from '../../../interface/agent/file-tools';

const ctx = AgentRunContext.create({ userId: 'owner-1', threadId: 't-1' });

function build(overrides: Partial<Record<keyof FileToolsDeps, unknown>> = {}): {
    deps: Record<string, Record<string, Mock>>;
    tools: ReturnType<typeof createFileTools>;
} {
    const entry = { name: 'a.xlsx', sizeBytes: 10 };
    const deps = {
        viewImage: { execute: vi.fn().mockResolvedValue(ImageDescription.of('На фото кот')) },
        importFile: { execute: vi.fn().mockResolvedValue(entry) },
        files: {
            list: vi.fn().mockResolvedValue([{ ...entry, kind: 'xlsx' }]),
            readText: vi.fn().mockResolvedValue({ text: 'abc', nextOffset: 3 }),
            writeText: vi.fn().mockResolvedValue(entry),
            delete: vi.fn().mockResolvedValue(undefined),
            rename: vi.fn().mockResolvedValue(entry),
        },
        xlsx: {
            inspect: vi.fn().mockResolvedValue({ sheets: [] }),
            read: vi.fn().mockResolvedValue({ rows: [[{ kind: 'text', value: 'x' }]] }),
        },
        docx: {
            read: vi.fn().mockResolvedValue({ blocks: [], skippedImages: 0 }),
            edit: vi.fn().mockResolvedValue({ applied: 1, replacements: 0, warnings: [] }),
        },
        presentation: {
            read: vi.fn().mockResolvedValue({ slides: [], skippedImages: 0 }),
        },
        verify: { execute: vi.fn().mockResolvedValue('Файл принят') },
        exportPdf: {
            run: vi.fn().mockResolvedValue({ pdfName: 'report.pdf', sizeBytes: 2048 }),
        },
        publish: {
            execute: vi.fn().mockResolvedValue(
                AttachmentRef.of({
                    fileId: 'f9',
                    name: 'a.xlsx',
                    mediaType: 'application/x',
                    kind: 'document',
                    sizeBytes: 10,
                }),
            ),
        },
        ...overrides,
    };
    return {
        deps: deps as unknown as Record<string, Record<string, Mock>>,
        tools: createFileTools(deps as unknown as FileToolsDeps, ctx),
    };
}

describe('createFileTools', () => {
    it('регистрирует все инструменты, view_image — только при наличии vision', () => {
        const names = Object.keys(build().tools);
        for (const n of [
            'view_image',
            'import_file',
            'list_workspace',
            'read_text',
            'write_text',
            'delete_file',
            'rename_file',
            'xlsx_inspect',
            'xlsx_read',
            'docx_read',
            'docx_edit',
            'pptx_read',
            'file_verify',
            'publish_file',
            'export_pdf',
        ]) {
            expect(names).toContain(n);
        }
        expect(Object.keys(build({ viewImage: null }).tools)).not.toContain('view_image');
    });

    it('view_image берёт пользователя из ctx и возвращает текст', async () => {
        const { deps, tools } = build();
        const viewImage = tools.view_image;
        if (viewImage === undefined) throw new Error('view_image is not registered');
        const out = await viewImage.invoke({ fileId: 'f1', question: 'что?' });
        expect(out).toContain('На фото кот');
        expect(deps.viewImage.execute).toHaveBeenCalledWith({
            ctx,
            fileId: 'f1',
            question: 'что?',
        });
    });

    it('строгая схема: лишнее поле (в т.ч. userId) отклоняется текстом, use case не вызывается', async () => {
        const { deps, tools } = build();
        const out = await tools.import_file.invoke({ fileId: 'f1', userId: 'evil' });
        expect(out).toContain('userId');
        expect(deps.importFile.execute).not.toHaveBeenCalled();
    });

    it('ошибка валидации возвращается текстом', async () => {
        const { tools } = build();
        const out = await tools.read_text.invoke({ name: 'a.txt', length: -1 });
        expect(typeof out).toBe('string');
        expect(out).toMatch(/length/);
    });

    it('WorkspaceError возвращается агенту текстом, а не исключением', async () => {
        const { deps, tools } = build();
        deps.importFile.execute.mockRejectedValue(
            new WorkspaceError(WorkspaceErrorCode.NotFound, 'файл не найден'),
        );
        const out = await tools.import_file.invoke({ fileId: 'f1' });
        expect(out).toContain('файл не найден');
    });

    it('неизвестная ошибка тоже не прерывает запуск и не раскрывает детали', async () => {
        const { deps, tools } = build();
        deps.files.list.mockRejectedValue(new Error('secret db password'));
        const out = await tools.list_workspace.invoke({});
        expect(out).not.toContain('secret');
        expect(out).toMatch(/не удалось/i);
    });

    it('read_text возвращает text и nextOffset', async () => {
        const { deps, tools } = build();
        const out = await tools.read_text.invoke({ name: 'a.txt', offset: 0, length: 3 });
        expect(JSON.parse(out)).toEqual({ text: 'abc', nextOffset: 3 });
        expect(deps.files.readText).toHaveBeenCalledWith({
            ctx,
            name: 'a.txt',
            offset: 0,
            length: 3,
        });
    });

    it('xlsx_read вызывает use case с листом и диапазоном', async () => {
        const { deps, tools } = build();
        await tools.xlsx_read.invoke({ name: 'a.xlsx', sheet: 'L', range: 'A1:B2' });
        expect(deps.xlsx.read).toHaveBeenCalledWith({
            ctx,
            name: 'a.xlsx',
            sheet: 'L',
            range: 'A1:B2',
        });
    });

    it('инструментов строгого создания документов нет', () => {
        const { tools } = build();
        const names = Object.keys(tools);
        for (const removed of [
            'xlsx_create',
            'xlsx_write',
            'xlsx_sheet_add',
            'xlsx_sheet_remove',
            'docx_create',
            'pptx_create',
        ]) {
            expect(names).not.toContain(removed);
        }
    });

    it('docx_read принимает offset', async () => {
        const { deps, tools } = build();
        await tools.docx_read.invoke({ name: 'd.docx', offset: 4 });
        expect(deps.docx.read).toHaveBeenCalledWith({ ctx, name: 'd.docx', offset: 4 });
    });

    it('publish_file возвращает AttachmentRef', async () => {
        const { deps, tools } = build();
        const raw = await tools.publish_file.invoke({ name: 'a.xlsx' });
        const out: unknown = JSON.parse(raw);
        expect(out).toMatchObject({ fileId: 'f9', name: 'a.xlsx', kind: 'document' });
        expect(deps.publish.execute).toHaveBeenCalledWith({ ctx, name: 'a.xlsx' });
    });

    it('rename_file и delete_file вызывают use case', async () => {
        const { deps, tools } = build();
        await tools.rename_file.invoke({ name: 'a', newName: 'b' });
        await tools.delete_file.invoke({ name: 'a' });
        expect(deps.files.rename).toHaveBeenCalledWith({ ctx, name: 'a', newName: 'b' });
        expect(deps.files.delete).toHaveBeenCalledWith({ ctx, name: 'a' });
    });

    it('неизвестная ошибка логируется с err, инструментом и идентификаторами запуска', async () => {
        const logger = { error: vi.fn() };
        const failure = new Error('boom');
        const deps = {
            files: { list: vi.fn().mockRejectedValue(failure) },
        };
        const tools = createFileTools(
            deps as unknown as FileToolsDeps,
            ctx,
            logger as unknown as PinoLogger,
        );

        await tools.list_workspace.invoke({});

        expect(logger.error).toHaveBeenCalledWith(
            { err: failure, tool: 'list_workspace', userId: 'owner-1', threadId: 't-1' },
            'File tool failed',
        );
    });

    it('docx_edit передаёт операции пачкой в use case', async () => {
        const { deps, tools } = build();
        const operations = [
            { type: 'set_paragraph_text', paragraph: 2, text: 'Новый' },
            { type: 'set_table_cell', table: 1, row: 1, column: 2, text: '5' },
            { type: 'replace_text', find: 'a', replace: 'b' },
            { type: 'delete_paragraph', paragraph: 3 },
            { type: 'insert_paragraph_after', paragraph: 1, text: 'вставка' },
        ];
        const out = await tools.docx_edit.invoke({ name: 'd.docx', operations });
        expect(JSON.parse(out)).toEqual({ applied: 1, replacements: 0, warnings: [] });
        expect(deps.docx.edit).toHaveBeenCalledWith({ ctx, name: 'd.docx', operations });
    });

    it('docx_edit: неизвестная операция отклоняется текстом, use case не вызывается', async () => {
        const { deps, tools } = build();
        const out = await tools.docx_edit.invoke({
            name: 'd.docx',
            operations: [{ type: 'explode', paragraph: 1 }],
        });
        expect(out).toMatch(/operations/);
        expect(deps.docx.edit).not.toHaveBeenCalled();
    });

    it('docx_edit: ошибка операции возвращается текстом с номером', async () => {
        const { deps, tools } = build();
        deps.docx.edit.mockRejectedValue(new EditOperationError(2, 'абзаца 9 нет'));
        const out = await tools.docx_edit.invoke({
            name: 'd.docx',
            operations: [{ type: 'delete_paragraph', paragraph: 9 }],
        });
        expect(out).toContain('операция 2');
        expect(out).toContain('абзаца 9 нет');
    });

    it('pptx_read читает презентацию с указанного слайда', async () => {
        const { deps, tools } = build();
        await tools.pptx_read.invoke({ name: 'p.pptx', fromSlide: 3 });
        expect(deps.presentation.read).toHaveBeenCalledWith(ctx, {
            name: 'p.pptx',
            fromSlide: 3,
        });
        await tools.pptx_read.invoke({ name: 'p.pptx' });
        expect(deps.presentation.read).toHaveBeenLastCalledWith(ctx, { name: 'p.pptx' });
    });

    it('file_verify возвращает текст отчёта', async () => {
        const { deps, tools } = build();
        const out = await tools.file_verify.invoke({ name: 'a.xlsx' });
        expect(out).toBe('Файл принят');
        expect(deps.verify.execute).toHaveBeenCalledWith(ctx, 'a.xlsx');
    });

    it('file_verify: ошибка проверки возвращается текстом', async () => {
        const { deps, tools } = build();
        deps.verify.execute.mockRejectedValue(
            new WorkspaceError(WorkspaceErrorCode.NotFound, 'файл не найден'),
        );
        expect(await tools.file_verify.invoke({ name: 'a.xlsx' })).toContain('файл не найден');
    });

    it('publish_file: ошибка шлюза уходит агенту текстом, запуск продолжается', async () => {
        const { deps, tools } = build();
        deps.publish.execute.mockRejectedValue(
            new DocumentVerificationRequiredError('файл требует проверки: вызови file_verify'),
        );
        const out = await tools.publish_file.invoke({ name: 'a.xlsx' });
        expect(out).toContain('файл требует проверки');
    });

    it('publish_file отдаёт оставшиеся замечания в результате', async () => {
        const { deps, tools } = build();
        deps.publish.execute.mockResolvedValue({
            fileId: 'f9',
            name: 'a.xlsx',
            mediaType: 'x',
            kind: 'document',
            sizeBytes: 1,
            remainingIssues: ['Страница 2: текст обрезан'],
        });
        const out: unknown = JSON.parse(await tools.publish_file.invoke({ name: 'a.xlsx' }));
        expect(out).toMatchObject({ remainingIssues: ['Страница 2: текст обрезан'] });
    });

    describe('export_pdf', () => {
        it('возвращает текст с именем и размером PDF', async () => {
            const { deps, tools } = build();
            const out = await tools.export_pdf.invoke({ name: 'report.docx' });
            expect(deps.exportPdf.run).toHaveBeenCalledWith(ctx, 'report.docx');
            expect(out).toContain('report.pdf');
            expect(out).toContain('2048');
        });

        it('ошибка экспорта уходит агенту текстом, запуск продолжается', async () => {
            const { deps, tools } = build();
            deps.exportPdf.run.mockRejectedValue(
                new PdfExportUnavailableError('экспорт в PDF сейчас недоступен'),
            );
            const out = await tools.export_pdf.invoke({ name: 'report.docx' });
            expect(out).toContain('экспорт в PDF сейчас недоступен');
        });

        it('строгая схема: лишнее поле отклоняется, use case не вызывается', async () => {
            const { deps, tools } = build();
            const out = await tools.export_pdf.invoke({ name: 'a.docx', userId: 'evil' });
            expect(out).toContain('userId');
            expect(deps.exportPdf.run).not.toHaveBeenCalled();
        });

        it('регистрируется и при выключенном запуске скриптов', () => {
            const names = Object.keys(build({ script: null }).tools);
            expect(names).toContain('export_pdf');
            expect(names).not.toContain('run_script');
        });
    });

    it('общие со специалистом по презентациям фабрики экспортируются по отдельности', () => {
        const { deps } = build();
        const factories = [
            fileTools.createFileVerifyTool,
            fileTools.createPublishFileTool,
            fileTools.createExportPdfTool,
            fileTools.createListWorkspaceTool,
            fileTools.createImportFileTool,
            fileTools.createXlsxReadTool,
            fileTools.createDocxReadTool,
            fileTools.createPptxReadTool,
        ];
        const names = factories.map((create) => create(deps as unknown as FileToolsDeps, ctx).name);
        expect(names).toEqual([
            'file_verify',
            'publish_file',
            'export_pdf',
            'list_workspace',
            'import_file',
            'xlsx_read',
            'docx_read',
            'pptx_read',
        ]);
    });

    describe('run_script', () => {
        const limits = ScriptExecutionLimits.of({
            timeoutSec: 60,
            timeoutMaxSec: 180,
            memoryMb: 512,
            outputMaxChars: 20000,
            maxConcurrent: 2,
            queueWaitSec: 30,
        });
        const result = ScriptResult.of({
            exitCode: 0,
            output: 'готово',
            timedOut: false,
            durationMs: 120,
            changes: { created: ['a.xlsx'], modified: [], deleted: [], rejected: [] },
            outputMaxChars: 20000,
        });
        const withScript = (
            execute: Mock = vi.fn().mockResolvedValue(result),
        ): { execute: Mock; overrides: Record<string, unknown> } => ({
            execute,
            overrides: { script: { run: { execute }, limits } },
        });
        const runScriptOf = (tools: object): { invoke(i: unknown): Promise<string> } => {
            const tool = (
                tools as Record<string, { invoke(i: unknown): Promise<string> } | undefined>
            ).run_script;
            if (tool === undefined) throw new Error('run_script is not registered');
            return tool;
        };

        it('не регистрируется без scriptExecution', () => {
            expect(Object.keys(build().tools)).not.toContain('run_script');
            expect(Object.keys(build({ script: null }).tools)).not.toContain('run_script');
        });

        it('регистрируется при включённом запуске и возвращает ScriptResult.toText()', async () => {
            const { execute, overrides } = withScript();
            const { tools } = build(overrides);
            const runScript = runScriptOf(tools);
            const out = await runScript.invoke({ code: 'console.log(1)', timeoutSec: 90 });
            expect(out).toBe(result.toText());
            const request = execute.mock.calls[0]?.[1] as { code: string; timeoutSec: number };
            expect(execute.mock.calls[0]?.[0]).toBe(ctx);
            expect(request.code).toBe('console.log(1)');
            expect(request.timeoutSec).toBe(90);
        });

        it.each([
            ['оба поля', { code: 'x', fileName: 'a.js' }],
            ['ни одного поля', {}],
            ['таймаут выше максимума', { code: 'x', timeoutSec: 181 }],
        ])('ошибка запроса текстом, запуска нет: %s', async (_name, input) => {
            const { execute, overrides } = withScript();
            const { tools } = build(overrides);
            const runScript = runScriptOf(tools);
            const out = await runScript.invoke(input);
            expect(out).toMatch(/^Ошибка/);
            expect(execute).not.toHaveBeenCalled();
        });

        it('занятые слоты и откат уходят агенту текстом', async () => {
            const execute = vi
                .fn()
                .mockRejectedValueOnce(
                    new WorkspaceError(
                        WorkspaceErrorCode.ScriptBusy,
                        'Все слоты запуска скриптов заняты, повторите позже',
                    ),
                )
                .mockRejectedValueOnce(
                    new DocumentVerificationRequiredError('лимит кругов исчерпан'),
                );
            const { tools } = build(withScript(execute).overrides);
            const runScript = runScriptOf(tools);
            expect(await runScript.invoke({ code: 'x' })).toContain('слоты');
            expect(await runScript.invoke({ code: 'x' })).toMatch(/^Ошибка/);
        });
    });

    it('file_verify: внутренняя ошибка проверки — общий текст без подробностей причины', async () => {
        const { deps, tools } = build();
        deps.verify.execute.mockRejectedValue(
            new VerificationInternalError(new Error('secret stack /srv/x')),
        );
        const out = await tools.file_verify.invoke({ name: 'a.xlsx' });
        expect(out).toContain('внутренней ошибки');
        expect(out).not.toContain('secret');
        expect(out).not.toContain('/srv');
    });
});
