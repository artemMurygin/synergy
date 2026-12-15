import { Injectable } from '@nestjs/common';
import type { AgentRunContext } from '../../../shared/agent-capability';
import { WorkspaceError, WorkspaceErrorCode } from '../domain/errors';
import {
    SpreadsheetPort,
    type ReadRangeResult,
    type WorkbookInfo,
} from '../domain/ports/spreadsheet.port';
import { WorkspaceStoragePort } from '../domain/ports/workspace-storage.port';
import { WorkspaceFileName } from '../domain/workspace-file-name';
import { WorkspaceFactory } from './workspace-factory';

/** Чтение xlsx в рабочей папке запуска. Ошибки файлов — WorkspaceError с текстом для агента. */
@Injectable()
export class XlsxUseCases {
    constructor(
        private readonly factory: WorkspaceFactory,
        private readonly storage: WorkspaceStoragePort,
        private readonly spreadsheet: SpreadsheetPort,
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

    private async load(ctx: AgentRunContext, rawName: string): Promise<Buffer> {
        const name = xlsxName(rawName);
        const workspace = this.factory.forRun(ctx);
        if (!workspace.has(name)) throw notFound(name);
        return this.storage.read(this.factory.workspaceIdOf(ctx), name);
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
