import { Injectable } from '@nestjs/common';
import type { AgentRunContext } from '../../../shared/agent-capability';
import { CellValue, type CellInput } from '../domain/cell-value';
import { WorkspaceError, WorkspaceErrorCode } from '../domain/errors';
import {
    SpreadsheetPort,
    type ReadRangeResult,
    type WorkbookInfo,
} from '../domain/ports/spreadsheet.port';
import { WorkspaceStoragePort } from '../domain/ports/workspace-storage.port';
import type { WorkspaceFileEntry } from '../domain/run-workspace';
import type { SheetSpec } from '../domain/sheet-spec';
import { WorkspaceFileName } from '../domain/workspace-file-name';
import { VerificationLedgers } from './verification-ledgers';
import { WorkspaceFactory } from './workspace-factory';

/** Операции с xlsx в рабочей папке запуска. Ошибки файлов — WorkspaceError с текстом для агента. */
@Injectable()
export class XlsxUseCases {
    /** Хвост очереди правок по ключу «папка запуска + файл»: параллельные tool calls идут по очереди. */
    private readonly editQueues = new Map<string, Promise<unknown>>();

    constructor(
        private readonly factory: WorkspaceFactory,
        private readonly storage: WorkspaceStoragePort,
        private readonly spreadsheet: SpreadsheetPort,
        private readonly ledgers: VerificationLedgers,
    ) {}

    async inspect(input: { ctx: AgentRunContext; name: string }): Promise<WorkbookInfo> {
        const data = await this.load(input.ctx, input.name);
        return this.spreadsheet.inspect(data);
    }

    async read(input: {
        ctx: AgentRunContext;
        name: string;
        sheet: string;
        range?: string;
    }): Promise<ReadRangeResult> {
        const data = await this.load(input.ctx, input.name);
        return this.spreadsheet.read(data, input.sheet, input.range);
    }

    async create(input: {
        ctx: AgentRunContext;
        name: string;
        sheets: readonly SheetSpec[];
    }): Promise<WorkspaceFileEntry> {
        const name = xlsxName(input.name);
        this.ledgers.for(input.ctx).assertEditable(name.value);
        const workspace = this.factory.forRun(input.ctx);
        if (input.sheets.length === 0) {
            throw new WorkspaceError(WorkspaceErrorCode.InvalidSpec, 'Нужен хотя бы один лист');
        }
        const data = await this.spreadsheet.create(input.sheets);

        workspace.reserve(name, data.length);
        try {
            await this.storage.write(this.factory.workspaceIdOf(input.ctx), name, data);
        } catch (error) {
            workspace.release(name);
            throw error;
        }
        return { name: name.value, sizeBytes: data.length };
    }

    async write(input: {
        ctx: AgentRunContext;
        name: string;
        sheet: string;
        range: string;
        values: readonly (readonly CellInput[])[];
    }): Promise<WorkspaceFileEntry> {
        const values = input.values.map((row) => row.map((cell) => CellValue.from(cell)));
        return this.change(input.ctx, input.name, (data) =>
            this.spreadsheet.write(data, input.sheet, input.range, values),
        );
    }

    addSheet(input: {
        ctx: AgentRunContext;
        name: string;
        sheet: SheetSpec;
    }): Promise<WorkspaceFileEntry> {
        return this.change(input.ctx, input.name, (data) =>
            this.spreadsheet.addSheet(data, input.sheet),
        );
    }

    removeSheet(input: {
        ctx: AgentRunContext;
        name: string;
        sheet: string;
    }): Promise<WorkspaceFileEntry> {
        return this.change(input.ctx, input.name, (data) =>
            this.spreadsheet.removeSheet(data, input.sheet),
        );
    }

    private async load(ctx: AgentRunContext, rawName: string): Promise<Buffer> {
        const name = xlsxName(rawName);
        const workspace = this.factory.forRun(ctx);
        if (!workspace.has(name)) throw notFound(name);
        return this.storage.read(this.factory.workspaceIdOf(ctx), name);
    }

    /**
     * Сериализует правки одной книги: ToolNode выполняет параллельные вызовы одного шага через
     * Promise.all, и без очереди read-modify-write затирает чужие изменения.
     */
    private change(
        ctx: AgentRunContext,
        rawName: string,
        transform: (data: Buffer) => Promise<Buffer>,
    ): Promise<WorkspaceFileEntry> {
        const key = `${this.factory.workspaceIdOf(ctx)}/${xlsxName(rawName).value}`;
        const tail = this.editQueues.get(key) ?? Promise.resolve();
        const result = tail.then(() => this.applyChange(ctx, rawName, transform));
        const settled = result.then(
            () => undefined,
            () => undefined,
        );
        this.editQueues.set(key, settled);
        void settled.then(() => {
            if (this.editQueues.get(key) === settled) this.editQueues.delete(key);
        });
        return result;
    }

    /** Пересохраняет изменённую книгу в той же папке; при сбое записи учёт возвращается к прежнему. */
    private async applyChange(
        ctx: AgentRunContext,
        rawName: string,
        transform: (data: Buffer) => Promise<Buffer>,
    ): Promise<WorkspaceFileEntry> {
        const name = xlsxName(rawName);
        this.ledgers.for(ctx).assertEditable(name.value);
        const workspace = this.factory.forRun(ctx);
        const workspaceId = this.factory.workspaceIdOf(ctx);
        const previousSize = workspace.has(name) ? workspace.sizeOf(name) : undefined;
        if (previousSize === undefined) throw notFound(name);

        const changed = await transform(await this.storage.read(workspaceId, name));
        workspace.resize(name, changed.length);
        try {
            await this.storage.write(workspaceId, name, changed);
        } catch (error) {
            workspace.resize(name, previousSize);
            throw error;
        }
        return { name: name.value, sizeBytes: changed.length };
    }
}

function xlsxName(raw: string): WorkspaceFileName {
    const name = WorkspaceFileName.of(raw);
    if (!name.value.toLowerCase().endsWith('.xlsx')) {
        throw new WorkspaceError(
            WorkspaceErrorCode.NotXlsx,
            `Ожидался xlsx, а файл «${name.value}» имеет другое расширение`,
        );
    }
    return name;
}

function notFound(name: WorkspaceFileName): WorkspaceError {
    return new WorkspaceError(
        WorkspaceErrorCode.NotFound,
        `Файл «${name.value}» не найден в рабочей папке`,
    );
}
