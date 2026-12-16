import { describe, expect, it, vi, type Mock } from 'vitest';
import { AgentRunContext } from '../../../../../shared/agent-capability';
import { EditOperationError, WorkspaceError, WorkspaceErrorCode } from '../../../domain/errors';
import { ScriptExecutionLimits } from '../../../domain/script-execution-limits';
import { ScriptResult } from '../../../domain/script-result';
import type { FileToolsDeps } from '../../../interface/agent/file-tools';
import { createPresentationTools } from '../../../interface/agent/presentation-tools';

const ctx = AgentRunContext.create({ userId: 'owner-1', threadId: 't-1' });

function build(): {
    deps: Record<string, Record<string, Mock>>;
    tools: ReturnType<typeof createPresentationTools>;
} {
    const deps = {
        importFile: { execute: vi.fn().mockResolvedValue({ name: 'a.pptx', sizeBytes: 1 }) },
        files: { list: vi.fn().mockResolvedValue([]) },
        xlsx: { read: vi.fn().mockResolvedValue({ rows: [] }) },
        docx: { read: vi.fn().mockResolvedValue({ blocks: [] }) },
        presentation: {
            read: vi.fn().mockResolvedValue({ slides: [] }),
            edit: vi.fn().mockResolvedValue({ applied: 1, replacements: 0, warnings: [] }),
        },
        verify: { execute: vi.fn().mockResolvedValue('Файл принят') },
        exportPdf: { run: vi.fn().mockResolvedValue({ pdfName: 'p.pdf', sizeBytes: 10 }) },
        publish: { execute: vi.fn().mockResolvedValue({ fileId: 'f1' }) },
    };
    return {
        deps: deps,
        tools: createPresentationTools(deps as unknown as FileToolsDeps, ctx),
    };
}

describe('createPresentationTools', () => {
    it('регистрирует инструменты чтения и правки презентаций и общие, без строгого создания', () => {
        const names = Object.keys(build().tools).sort();
        expect(names).toEqual(
            [
                'docx_read',
                'export_pdf',
                'file_verify',
                'import_file',
                'list_workspace',
                'pptx_edit',
                'pptx_read',
                'publish_file',
                'xlsx_read',
            ].sort(),
        );
    });

    it('export_pdf экспортирует презентацию через use case и отвечает текстом', async () => {
        const { deps, tools } = build();
        const out = await tools.export_pdf.invoke({ name: 'p.pptx' });
        expect(deps.exportPdf.run).toHaveBeenCalledWith(ctx, 'p.pptx');
        expect(out).toContain('p.pdf');
        expect(out).toContain('10');
    });

    it('инструмента pptx_create нет', () => {
        expect(Object.keys(build().tools)).not.toContain('pptx_create');
    });

    it('pptx_read передаёт fromSlide только когда он задан', async () => {
        const { deps, tools } = build();
        await tools.pptx_read.invoke({ name: 'p.pptx', fromSlide: 4 });
        expect(deps.presentation.read).toHaveBeenCalledWith(ctx, { name: 'p.pptx', fromSlide: 4 });
        await tools.pptx_read.invoke({ name: 'p.pptx' });
        expect(deps.presentation.read).toHaveBeenLastCalledWith(ctx, { name: 'p.pptx' });
    });

    it('pptx_edit передаёт пачку операций и возвращает итог', async () => {
        const { deps, tools } = build();
        const operations = [
            { type: 'set_shape_text', slide: 1, shape: 2, paragraphs: ['Новый'] },
            { type: 'set_table_cell', slide: 2, table: 0, row: 1, column: 1, text: '5' },
            { type: 'replace_text', find: 'a', replace: 'b' },
            { type: 'delete_slide', slide: 3 },
            { type: 'duplicate_slide', slide: 1, after: 2 },
            { type: 'move_slide', slide: 1, to: 2 },
        ];
        const out = await tools.pptx_edit.invoke({ name: 'p.pptx', operations });
        expect(JSON.parse(out)).toEqual({ applied: 1, replacements: 0, warnings: [] });
        expect(deps.presentation.edit).toHaveBeenCalledWith(ctx, { name: 'p.pptx', operations });
    });

    it('pptx_edit: неизвестная операция отклоняется, ошибка операции несёт номер', async () => {
        const { deps, tools } = build();
        const bad = await tools.pptx_edit.invoke({
            name: 'p.pptx',
            operations: [{ type: 'explode', slide: 1 }],
        });
        expect(bad).toMatch(/Ошибка входных данных/);
        expect(deps.presentation.edit).not.toHaveBeenCalled();

        deps.presentation.edit.mockRejectedValue(new EditOperationError(3, 'слайда 9 нет'));
        const out = await tools.pptx_edit.invoke({
            name: 'p.pptx',
            operations: [{ type: 'delete_slide', slide: 9 }],
        });
        expect(out).toContain('операция 3');
        expect(out).toContain('слайда 9 нет');
    });

    it('общие инструменты работают через те же use cases', async () => {
        const { deps, tools } = build();
        expect(await tools.file_verify.invoke({ name: 'p.pptx' })).toBe('Файл принят');
        expect(deps.verify.execute).toHaveBeenCalledWith(ctx, 'p.pptx');
        await tools.publish_file.invoke({ name: 'p.pptx' });
        expect(deps.publish.execute).toHaveBeenCalledWith({ ctx, name: 'p.pptx' });
        await tools.list_workspace.invoke({});
        expect(deps.files.list).toHaveBeenCalledWith({ ctx });
        await tools.import_file.invoke({ fileId: 'f1' });
        expect(deps.importFile.execute).toHaveBeenCalledWith({ ctx, fileId: 'f1' });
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
            durationMs: 5,
            changes: { created: ['p.pptx'], modified: [], deleted: [], rejected: [] },
            outputMaxChars: 20000,
        });

        it('регистрируется только при включённом запуске', () => {
            expect(Object.keys(build().tools)).not.toContain('run_script');
            const execute = vi.fn();
            const deps = { script: { run: { execute }, limits } } as unknown as FileToolsDeps;
            expect(Object.keys(createPresentationTools(deps, ctx))).toContain('run_script');
        });

        it('возвращает ScriptResult.toText(), ошибки запроса и слотов текстом', async () => {
            const execute = vi
                .fn()
                .mockResolvedValueOnce(result)
                .mockRejectedValueOnce(
                    new WorkspaceError(
                        WorkspaceErrorCode.ScriptBusy,
                        'Все слоты запуска скриптов заняты, повторите позже',
                    ),
                );
            const deps = { script: { run: { execute }, limits } } as unknown as FileToolsDeps;
            const { run_script: runScript } = createPresentationTools(deps, ctx) as unknown as {
                run_script: { invoke(i: unknown): Promise<string> };
            };
            expect(await runScript.invoke({ fileName: 'build.js' })).toBe(result.toText());
            expect(await runScript.invoke({ code: 'x' })).toContain('слоты');
            expect(await runScript.invoke({ code: 'x', fileName: 'a.js' })).toMatch(/^Ошибка/);
            expect(execute).toHaveBeenCalledTimes(2);
        });
    });
});
