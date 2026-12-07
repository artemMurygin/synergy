import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { ConversionFailedError, WorkspaceError } from '../domain/errors';
import type { ConversionTarget } from '../domain/conversion-target';
import { OfficeEnginePort, type RenderResult } from '../domain/ports/office-engine.port';
import { type WorkspaceInspectorPort } from '../domain/ports/workspace-inspector.port';
import { type WorkspaceStoragePort } from '../domain/ports/workspace-storage.port';
import type { RecalcReport } from '../domain/recalc-report';
import { type WorkspaceFileName } from '../domain/workspace-file-name';
import { runSoffice } from './libreoffice-profile';
import { type PopplerRenderer } from './poppler-renderer';
import { transferCachedValues } from './xlsx-cached-values';

export interface LibreOfficeEngineConfig {
    convertTimeoutMs: number;
    renderTimeoutMs: number;
    renderDpi: number;
    recalcMaxLocations: number;
    /** Бинарник soffice (по умолчанию `soffice`). */
    sofficeBinary?: string;
    /** Путь к bwrap: задан в strict-режиме, когда bwrap доступен. */
    bwrap?: string;
}

const CORRUPTED = 'файл повреждён';

/** LibreOffice + poppler: пересчёт формул, конвертация и рендер страниц документов. */
export class LibreOfficeEngine extends OfficeEnginePort {
    constructor(
        private readonly storage: WorkspaceStoragePort,
        private readonly inspector: WorkspaceInspectorPort,
        private readonly poppler: PopplerRenderer,
        private readonly config: LibreOfficeEngineConfig,
    ) {
        super();
    }

    async recalc(workspaceId: string, file: WorkspaceFileName): Promise<RecalcReport> {
        const original = await this.storage.read(workspaceId, file);
        const recalculated = await this.withOperation(workspaceId, async (op) => {
            const input = await this.stage(op, 'xlsx', original);
            return this.convertTo(op, input, 'xlsx', this.config.convertTimeoutMs);
        });
        let result;
        try {
            result = await transferCachedValues(
                original,
                recalculated,
                this.config.recalcMaxLocations,
            );
        } catch (error) {
            if (error instanceof WorkspaceError) throw error;
            throw new ConversionFailedError(CORRUPTED, error instanceof Error ? error : undefined);
        }
        await this.storage.write(workspaceId, file, result.data);
        return result.report;
    }

    async convert(
        workspaceId: string,
        source: WorkspaceFileName,
        target: ConversionTarget,
        outName: WorkspaceFileName,
    ): Promise<void> {
        const data = await this.storage.read(workspaceId, source);
        const converted = await this.withOperation(workspaceId, async (op) => {
            const input = await this.stage(op, target.sourceExt, data);
            return this.convertTo(op, input, target.target, this.config.convertTimeoutMs);
        });
        await this.storage.write(workspaceId, outName, converted);
    }

    async render(
        workspaceId: string,
        file: WorkspaceFileName,
        pages: { from: number; to: number },
    ): Promise<RenderResult> {
        const data = await this.storage.read(workspaceId, file);
        const timeout = this.config.renderTimeoutMs;
        return this.withOperation(workspaceId, async (op) => {
            const ext = extname(file.value).replace(/^\./, '').toLowerCase() || 'docx';
            const input = await this.stage(op, ext, data);
            const pdfPath = join(op, 'pdf', 'in.pdf');
            if (ext === 'pdf') {
                await mkdir(join(op, 'pdf'));
                await writeFile(pdfPath, data);
            } else {
                await this.convertTo(op, input, 'pdf', timeout, 'pdf');
            }
            const pageCount = await this.poppler.pageCount(pdfPath, timeout);
            const from = Math.max(pages.from, 1);
            const to = Math.min(pages.to, pageCount);
            if (from > to) return { pageCount, pages: [] };
            const outDir = join(op, 'png');
            await mkdir(outDir);
            const rendered = await this.poppler.renderPages(
                pdfPath,
                outDir,
                { from, to, dpi: this.config.renderDpi },
                timeout,
            );
            return { pageCount, pages: rendered };
        });
    }

    /** Временный каталог операции внутри служебного каталога запуска; удаляется в finally. */
    private async withOperation<T>(
        workspaceId: string,
        body: (operationDir: string) => Promise<T>,
    ): Promise<T> {
        const execDir = await this.inspector.execDir(workspaceId);
        const op = join(execDir, `op-${randomUUID()}`);
        await mkdir(op, { recursive: true });
        try {
            return await body(op);
        } finally {
            await rm(op, { recursive: true, force: true });
        }
    }

    private async stage(op: string, ext: string, data: Buffer): Promise<string> {
        const input = join(op, `in.${ext}`);
        await writeFile(input, data);
        return input;
    }

    /** `--convert-to <format>` в `<op>/<outSubDir>`; результат — содержимое `in.<format>`. */
    private async convertTo(
        op: string,
        input: string,
        format: string,
        timeoutMs: number,
        outSubDir = 'out',
    ): Promise<Buffer> {
        const outDir = join(op, outSubDir);
        await mkdir(outDir, { recursive: true });
        const execDir = join(op, '..');
        const result = await runSoffice(['--convert-to', format, '--outdir', outDir, input], {
            timeoutMs,
            execDir,
            binary: this.config.sofficeBinary,
            bwrap: this.config.bwrap,
            writableDirs: [op],
        });
        const output = join(outDir, `in.${format}`);
        let data: Buffer;
        try {
            data = await readFile(output);
        } catch {
            throw new ConversionFailedError(CORRUPTED);
        }
        if (result.exitCode !== 0 || data.length === 0) throw new ConversionFailedError(CORRUPTED);
        return data;
    }
}
