import { Injectable } from '@nestjs/common';
import type { AgentRunContext } from '../../../../shared/agent-capability';
import { ChatBinding } from '../../domain/google/chat-binding';
import { TemplateCatalog } from '../../domain/google/document-template';
import type { GoogleFile } from '../../domain/google/google-file';
import type { SpreadsheetOperation } from '../../domain/google/spreadsheet-operations';
import { GoogleDrivePort } from '../../domain/ports/google-drive.port';
import { GoogleSheetsPort } from '../../domain/ports/google-sheets.port';
import { GoogleFilesUseCases } from './google-files.use-cases';

export interface CreateSheetInput {
    title: string;
    templateKey?: string;
    operations: SpreadsheetOperation[];
}

/** Google Sheets: создание (пустая таблица или шаблон), операции, чтение диапазона. */
@Injectable()
export class GoogleSheetsUseCases {
    constructor(
        private readonly drive: GoogleDrivePort,
        private readonly sheets: GoogleSheetsPort,
        private readonly files: GoogleFilesUseCases,
        private readonly catalog: TemplateCatalog,
    ) {}

    async create(ctx: AgentRunContext, input: CreateSheetInput): Promise<GoogleFile> {
        const binding = ChatBinding.of({
            threadId: ctx.threadId,
            userId: ctx.userId,
            kind: 'spreadsheet',
        });
        const created =
            input.templateKey === undefined
                ? await this.drive.createEmpty({
                      title: input.title,
                      kind: 'spreadsheet',
                      binding,
                  })
                : await this.drive.copyTemplate({
                      template: this.catalog.find(input.templateKey, 'spreadsheet'),
                      title: input.title,
                      binding,
                  });
        if (input.operations.length === 0) return created;
        await this.sheets.apply({ id: created.id, operations: input.operations });
        return this.drive.get(created.id);
    }

    async apply(
        ctx: AgentRunContext,
        id: string,
        operations: SpreadsheetOperation[],
    ): Promise<GoogleFile> {
        const file = await this.files.loadForEdit(ctx, id, 'spreadsheet');
        await this.sheets.apply({ id: file.id, operations });
        return this.drive.get(file.id);
    }

    async read(
        ctx: AgentRunContext,
        id: string,
        range: string,
    ): Promise<{ rows: string[][]; nextRange?: string }> {
        const file = await this.files.loadOfKind(ctx, id, 'spreadsheet');
        return this.sheets.readRange({ id: file.id, range });
    }
}
