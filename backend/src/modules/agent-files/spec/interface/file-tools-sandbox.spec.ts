import { describe, expect, it, vi, type Mock } from 'vitest';
import { AgentRunContext } from '../../../../shared/agent-capability';
import {
    ExecutionBusyError,
    ScriptTimeoutError,
    WorkspaceErrorCode,
    WorkspaceLimitError,
} from '../../domain/errors';
import { ScriptResult } from '../../domain/script-result';
import { createFileTools, type FileToolsDeps } from '../../interface/agent/file-tools';

const ctx = AgentRunContext.create({ userId: 'owner-1', threadId: 't-1' });

const changes = { created: ['out.xlsx'], modified: ['a.xlsx'], removed: [], rejected: [] };

interface Built {
    deps: { script: { run: { execute: Mock } }; office: Record<string, { execute: Mock }> };
    tools: Record<string, { invoke: (input: unknown) => Promise<unknown> } | undefined>;
}

function build(
    options: { script?: boolean; office?: boolean; scriptResult?: ScriptResult } = {},
): Built {
    const { script = true, office = true } = options;
    const deps = {
        script: {
            run: {
                execute: vi.fn().mockResolvedValue(
                    options.scriptResult ??
                        ScriptResult.of({
                            exitCode: 0,
                            output: 'готово',
                            timedOut: false,
                            durationMs: 12,
                            changes,
                            outputMaxChars: 1000,
                        }),
                ),
            },
            defaultTimeoutSec: 60,
            maxTimeoutSec: 180,
        },
        office: {
            recalc: {
                execute: vi.fn().mockResolvedValue({
                    status: 'errors_found',
                    totalFormulas: 3,
                    totalErrors: 1,
                    errors: { '#DIV/0!': { count: 1, locations: ['A1'], omitted: 0 } },
                    notComputed: [],
                }),
            },
            preview: {
                execute: vi.fn().mockResolvedValue({
                    pageCount: 2,
                    pages: [{ page: 1, description: null, text: 't' }],
                    visionAvailable: false,
                    notes: [],
                }),
            },
            convert: { execute: vi.fn().mockResolvedValue({ name: 'a.pdf', sizeBytes: 9 }) },
        },
    };
    const full = {
        viewImage: null,
        importFile: {},
        files: {},
        xlsx: {},
        docx: {},
        publish: { execute: vi.fn().mockResolvedValue({ fileId: 'f1', warnings: ['w1'] }) },
        script: script ? deps.script : null,
        office: office ? deps.office : null,
    };
    return {
        deps,
        tools: createFileTools(full as unknown as FileToolsDeps, ctx),
    };
}

describe('регистрация инструментов песочницы и документов', () => {
    it('все четыре при включённых песочнице и office', () => {
        const names = Object.keys(build().tools);
        for (const n of ['run_script', 'xlsx_recalc', 'file_preview', 'file_convert']) {
            expect(names).toContain(n);
        }
    });

    it('без script нет run_script, остальные есть', () => {
        const names = Object.keys(build({ script: false }).tools);
        expect(names).not.toContain('run_script');
        expect(names).toContain('xlsx_recalc');
    });

    it('без office нет xlsx_recalc, file_preview, file_convert; run_script и publish_file есть', () => {
        const names = Object.keys(build({ office: false }).tools);
        for (const n of ['xlsx_recalc', 'file_preview', 'file_convert']) {
            expect(names).not.toContain(n);
        }
        expect(names).toContain('run_script');
        expect(names).toContain('publish_file');
    });
});

describe('run_script', () => {
    it('возвращает код, вывод и списки изменений; запрос строится по умолчанию', async () => {
        const { deps, tools } = build();
        const out = JSON.parse(
            String(await tools.run_script?.invoke({ language: 'python', code: 'print(1)' })),
        ) as Record<string, unknown>;

        expect(out).toMatchObject({
            exitCode: 0,
            output: 'готово',
            truncatedChars: 0,
            timedOut: false,
            created: ['out.xlsx'],
            modified: ['a.xlsx'],
            rejected: [],
        });
        const call = deps.script.run.execute.mock.calls[0] as [
            unknown,
            { language: string; timeoutSec: number },
        ];
        expect(call[0]).toBe(ctx);
        expect(call[1]).toMatchObject({ language: 'python', timeoutSec: 60 });
    });

    it('помечает обрезку вывода', async () => {
        const { tools } = build({
            scriptResult: ScriptResult.of({
                exitCode: 1,
                output: 'x'.repeat(100),
                timedOut: false,
                durationMs: 1,
                changes,
                outputMaxChars: 20,
            }),
        });
        const out = JSON.parse(
            String(await tools.run_script?.invoke({ language: 'node', code: 'a' })),
        ) as { truncatedChars: number; truncated: boolean };
        expect(out.truncatedChars).toBe(80);
        expect(out.truncated).toBe(true);
    });

    it('строгая схема: лишнее поле отклоняется текстом', async () => {
        const { deps, tools } = build();
        const out = await tools.run_script?.invoke({
            language: 'python',
            code: 'a',
            command: 'ls',
        });
        expect(out).toContain('command');
        expect(deps.script.run.execute).not.toHaveBeenCalled();
    });

    it('code и file вместе, неизвестный язык и таймаут выше максимума — текстом', async () => {
        const { deps, tools } = build();
        const both = await tools.run_script?.invoke({
            language: 'python',
            code: 'a',
            file: 'a.py',
        });
        const lang = await tools.run_script?.invoke({ language: 'ruby', code: 'a' });
        const long = await tools.run_script?.invoke({
            language: 'python',
            code: 'a',
            timeoutSec: 999,
        });
        expect(String(both)).toContain('code или file');
        expect(String(lang)).toContain('python или node');
        expect(String(long)).toContain('180');
        expect(deps.script.run.execute).not.toHaveBeenCalled();
    });

    it.each([
        ['занято', new ExecutionBusyError(), 'занят'],
        ['таймаут', new ScriptTimeoutError(60), 'превышено время'],
        [
            'лимит папки',
            new WorkspaceLimitError(WorkspaceErrorCode.FileCountLimit, 'слишком много файлов', 20),
            'слишком много файлов',
        ],
    ])('доменная ошибка (%s) уходит агенту текстом', async (_n, error, text) => {
        const { deps, tools } = build();
        deps.script.run.execute.mockRejectedValueOnce(error);
        const out = await tools.run_script?.invoke({ language: 'python', code: 'a' });
        expect(String(out)).toContain('Ошибка');
        expect(String(out)).toContain(text);
    });
});

describe('xlsx_recalc, file_preview, file_convert', () => {
    it('xlsx_recalc возвращает JSON-сводку', async () => {
        const { deps, tools } = build();
        const out = JSON.parse(String(await tools.xlsx_recalc?.invoke({ file: 'a.xlsx' }))) as {
            status: string;
        };
        expect(out.status).toBe('errors_found');
        expect(deps.office.recalc.execute).toHaveBeenCalledWith(ctx, 'a.xlsx');
    });

    it('file_preview передаёт страницы и вопрос', async () => {
        const { deps, tools } = build();
        const out = JSON.parse(
            String(
                await tools.file_preview?.invoke({
                    file: 'a.docx',
                    pages: [1, 2],
                    question: 'как?',
                }),
            ),
        ) as { pageCount: number };
        expect(out.pageCount).toBe(2);
        expect(deps.office.preview.execute).toHaveBeenCalledWith(ctx, 'a.docx', [1, 2], 'как?');
    });

    it('file_convert возвращает имя и размер; неверная цель — текстом', async () => {
        const { deps, tools } = build();
        const ok = JSON.parse(
            String(await tools.file_convert?.invoke({ file: 'a.docx', target: 'pdf' })),
        ) as { name: string };
        expect(ok.name).toBe('a.pdf');
        expect(deps.office.convert.execute).toHaveBeenCalledWith(ctx, 'a.docx', 'pdf');

        const bad = await tools.file_convert?.invoke({ file: 'a.docx', target: 'exe' });
        expect(String(bad)).toContain('target');
    });

    it('строгие схемы: лишнее поле отклоняется', async () => {
        const { deps, tools } = build();
        const out = await tools.xlsx_recalc?.invoke({ file: 'a.xlsx', userId: 'x' });
        expect(String(out)).toContain('userId');
        expect(deps.office.recalc.execute).not.toHaveBeenCalled();
    });

    it('доменная ошибка уходит текстом', async () => {
        const { deps, tools } = build();
        deps.office.recalc.execute.mockRejectedValueOnce(new ExecutionBusyError());
        expect(String(await tools.xlsx_recalc?.invoke({ file: 'a.xlsx' }))).toContain('занят');
    });
});

describe('publish_file', () => {
    it('показывает warnings агенту', async () => {
        const { tools } = build();
        const out = String(await tools.publish_file?.invoke({ name: 'a.xlsx' }));
        expect(out).toContain('warnings');
        expect(out).toContain('w1');
    });
});
