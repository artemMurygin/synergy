import { spawnSync } from 'node:child_process';
import { access, mkdir, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { PinoLogger } from 'nestjs-pino';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AgentRunContext, type AttachmentRef } from '../../../../shared/agent-capability';
import { ConvertFileUseCase } from '../../application/convert-file.use-case';
import { ImportFileUseCase } from '../../application/import-file.use-case';
import { PreviewFileUseCase } from '../../application/preview-file.use-case';
import { PublishFileUseCase } from '../../application/publish-file.use-case';
import { PublishedFileRegistries } from '../../application/published-file-registry';
import { RecalcRegistries } from '../../application/recalc-registries';
import { RecalcXlsxUseCase } from '../../application/recalc-xlsx.use-case';
import { RunScriptUseCase } from '../../application/run-script.use-case';
import { WorkspaceFactory } from '../../application/workspace-factory';
import { WorkspaceFilesUseCases } from '../../application/workspace-files.use-cases';
import { DocxUseCases } from '../../application/docx.use-cases';
import { XlsxUseCases } from '../../application/xlsx.use-cases';
import { ExecutionSlots } from '../../domain/execution-slots';
import {
    UserFilesPort,
    type FindOwnedFileResult,
    type SaveDocumentInput,
    type UserFileRef,
} from '../../domain/ports/user-files.port';
import { SandboxLimits } from '../../domain/sandbox-limits';
import { WorkspaceLimits } from '../../domain/workspace-limits';
import { DiskWorkspaceInspector } from '../../infrastructure/disk-workspace-inspector';
import { DiskWorkspaceStorage } from '../../infrastructure/disk-workspace-storage';
import { DocxWordDocument } from '../../infrastructure/docx-word-document';
import { ExcelJsSpreadsheet } from '../../infrastructure/exceljs-spreadsheet';
import { LibreOfficeEngine } from '../../infrastructure/libreoffice-engine';
import { OoxmlPackageValidator } from '../../infrastructure/ooxml-package-validator';
import { PopplerRenderer } from '../../infrastructure/poppler-renderer';
import { ProcessScriptRunner } from '../../infrastructure/process-script-runner';
import { createFileTools } from '../../interface/agent/file-tools';
import { FakeVision } from '../support/fake-vision';

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

function binary(name: string): string | null {
    const result = spawnSync('which', [name], { encoding: 'utf8' });
    const path = result.stdout.trim();
    return result.status === 0 && path !== '' ? path : null;
}

const python = binary('python3');
const hasOpenpyxl = python !== null && spawnSync(python, ['-c', 'import openpyxl']).status === 0;
const base = ['soffice', 'pdftoppm', 'pdfinfo', 'pdftotext'].every((b) => binary(b) !== null);
const softLimiter = binary('prlimit') === null ? 'ulimit' : 'prlimit';
const NODE_MODULES = resolve(__dirname, '..', '..', '..', '..', '..', 'node_modules');

/** Двойник модуля files: сохранённые документы остаются в памяти. */
class FakeUserFiles extends UserFilesPort {
    readonly saved: SaveDocumentInput[] = [];

    findOwned(): Promise<FindOwnedFileResult> {
        return Promise.resolve({ status: 'not_found' });
    }
    open(): Promise<Buffer | null> {
        return Promise.resolve(null);
    }
    saveDocument(input: SaveDocumentInput): Promise<UserFileRef> {
        this.saved.push(input);
        return Promise.resolve({
            id: `gen-${String(this.saved.length)}`,
            name: input.name,
            mediaType: input.mediaType,
            kind: 'document',
            sizeBytes: input.buffer.length,
        });
    }
}

const logger = {
    setContext: () => undefined,
    info: () => undefined,
    warn: () => undefined,
    error: () => undefined,
} as unknown as PinoLogger;

type OptionalTool = 'run_script' | 'xlsx_recalc' | 'file_preview' | 'file_convert';

describe.skipIf(!base || !hasOpenpyxl)(
    'agent-files: песочница, сквозные сценарии (реальные адаптеры)',
    () => {
        let scratch: string;
        let root: string;
        let userFiles: FakeUserFiles;
        let vision: FakeVision;
        let ctx: AgentRunContext;
        let events: AttachmentRef[];
        let tools: ReturnType<typeof createFileTools>;

        beforeEach(async () => {
            scratch = await mkdtemp(join(tmpdir(), 'sandbox-flow-'));
            root = join(scratch, 'root');
            await mkdir(root);
            userFiles = new FakeUserFiles();
            vision = new FakeVision();
            const storage = new DiskWorkspaceStorage(root);
            const inspector = new DiskWorkspaceInspector(root);
            const limits = WorkspaceLimits.of({ maxFiles: 20, maxBytes: 50_000_000 });
            const factory = new WorkspaceFactory(storage, limits);
            const slots = new ExecutionSlots(2);
            const registries = new RecalcRegistries();
            const engine = new LibreOfficeEngine(
                storage,
                inspector,
                new PopplerRenderer({ PATH: process.env.PATH ?? '', LANG: 'C.UTF-8' }),
                {
                    convertTimeoutMs: 60_000,
                    renderTimeoutMs: 90_000,
                    renderDpi: 100,
                    recalcMaxLocations: 50,
                },
            );
            const sandboxLimits = SandboxLimits.of(
                {
                    timeoutSec: 60,
                    memoryMb: 4096,
                    cpuSec: 120,
                    maxFileBytes: 50_000_000,
                    outputMaxChars: 20_000,
                },
                50_000_000,
            );
            const spreadsheet = new ExcelJsSpreadsheet();
            ctx = AgentRunContext.create({ userId: 'u1', threadId: 't1' });
            events = [];
            ctx.attachments.subscribe((file) => events.push(file));
            tools = createFileTools(
                {
                    viewImage: null,
                    importFile: new ImportFileUseCase(factory, storage, userFiles),
                    files: new WorkspaceFilesUseCases(factory, storage),
                    xlsx: new XlsxUseCases(factory, storage, spreadsheet),
                    docx: new DocxUseCases(factory, storage, new DocxWordDocument()),
                    publish: new PublishFileUseCase(
                        factory,
                        storage,
                        userFiles,
                        new PublishedFileRegistries(),
                        new OoxmlPackageValidator(),
                        registries,
                    ),
                    script: {
                        run: new RunScriptUseCase(
                            factory,
                            slots,
                            inspector,
                            new ProcessScriptRunner({
                                root,
                                pythonBin: python ?? 'python3',
                                nodeBin: binary('node') ?? process.execPath,
                                nodeModulesDir: NODE_MODULES,
                                softLimiter,
                            }),
                            sandboxLimits,
                            'soft',
                            30,
                            logger,
                        ),
                        defaultTimeoutSec: 60,
                        maxTimeoutSec: 180,
                    },
                    office: {
                        recalc: new RecalcXlsxUseCase(
                            factory,
                            storage,
                            engine,
                            slots,
                            registries,
                            30,
                        ),
                        preview: new PreviewFileUseCase(
                            factory,
                            slots,
                            engine,
                            vision,
                            5,
                            30,
                            logger,
                        ),
                        convert: new ConvertFileUseCase(factory, storage, engine, slots, 30),
                    },
                },
                ctx,
            );
        });

        const optional = async (
            name: OptionalTool,
            input: Record<string, unknown>,
        ): Promise<string> => {
            const found = tools[name];
            if (found === undefined) throw new Error(`инструмент ${name} не зарегистрирован`);
            return found.invoke(input);
        };

        afterEach(async () => {
            await ctx.finish();
            await rm(scratch, { recursive: true, force: true });
        });

        it('Python: xlsx с формулами -> отказ публикации -> xlsx_recalc -> превью -> публикация -> очистка', async () => {
            const code = [
                'import openpyxl',
                'wb = openpyxl.Workbook()',
                'ws = wb.active',
                'ws.title = "Продажи"',
                'ws.append(["Товар", "Сумма"])',
                'ws.append(["Яблоко", 10])',
                'ws.append(["Груша", 20])',
                'ws["A4"] = "Итого"',
                'ws["B4"] = "=SUM(B2:B3)"',
                'wb.save("sales.xlsx")',
            ].join('\n');
            const script = JSON.parse(
                await optional('run_script', { language: 'python', code }),
            ) as {
                exitCode: number;
                created: string[];
            };
            expect(script.exitCode).toBe(0);
            expect(script.created).toContain('sales.xlsx');

            const rejected = await tools.publish_file.invoke({ name: 'sales.xlsx' });
            expect(rejected).toContain('пересчитайте формулы');
            expect(userFiles.saved).toHaveLength(0);

            const recalc = JSON.parse(await optional('xlsx_recalc', { file: 'sales.xlsx' })) as {
                status: string;
                totalFormulas: number;
            };
            expect(recalc).toMatchObject({ status: 'success', totalFormulas: 1 });

            const preview = JSON.parse(await optional('file_preview', { file: 'sales.xlsx' })) as {
                pageCount: number;
                visionAvailable: boolean;
                pages: { page: number; description: string | null }[];
            };
            expect(preview.visionAvailable).toBe(true);
            expect(preview.pages[0]?.description).toMatch(/^описание /);
            expect(vision.calls.length).toBeGreaterThan(0);

            const published = JSON.parse(
                await tools.publish_file.invoke({ name: 'sales.xlsx' }),
            ) as {
                fileId: string;
                mediaType: string;
            };
            expect(published.mediaType).toBe(XLSX);
            expect(ctx.attachments.list().map((a) => a.fileId)).toEqual([published.fileId]);
            expect(events.map((a) => a.fileId)).toEqual([published.fileId]);

            const [dirName] = await readdir(root);
            expect(dirName).toBeDefined();
            await ctx.finish();
            expect(await readdir(root)).toEqual([]);
            await expect(access(join(root, `${dirName}.exec`))).rejects.toThrow();
        });

        it('Node: docx скриптом -> file_convert в PDF -> публикация', async () => {
            const code = [
                "const { Document, Packer, Paragraph } = require('docx');",
                "const fs = require('fs');",
                "const doc = new Document({ sections: [{ children: [new Paragraph('Отчёт')] }] });",
                "Packer.toBuffer(doc).then((b) => fs.writeFileSync('report.docx', b));",
            ].join('\n');
            const script = JSON.parse(await optional('run_script', { language: 'node', code })) as {
                exitCode: number;
                created: string[];
            };
            expect(script.exitCode).toBe(0);
            expect(script.created).toContain('report.docx');

            const converted = JSON.parse(
                await optional('file_convert', { file: 'report.docx', target: 'pdf' }),
            ) as { name: string; sizeBytes: number };
            expect(converted.name).toBe('report.pdf');
            expect(converted.sizeBytes).toBeGreaterThan(0);

            const published = JSON.parse(
                await tools.publish_file.invoke({ name: 'report.pdf' }),
            ) as {
                fileId: string;
            };
            expect(events.map((a) => a.fileId)).toEqual([published.fileId]);
            expect(userFiles.saved[0]?.buffer.subarray(0, 4).toString()).toBe('%PDF');
        });
    },
);
