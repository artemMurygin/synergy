import { Injectable } from '@nestjs/common';
import type { AgentRunContext } from '../../../../shared/agent-capability';
import { InvalidRemoteSpecError } from '../../domain/errors';
import { ChatBinding } from '../../domain/google/chat-binding';
import { DocHtml } from '../../domain/google/doc-html';
import { TemplateCatalog } from '../../domain/google/document-template';
import type { GoogleFile } from '../../domain/google/google-file';
import { RemoteFileId } from '../../domain/google/remote-file-id';
import { TextReplacement } from '../../domain/google/text-replacement';
import { GoogleDocsPort } from '../../domain/ports/google-docs.port';
import { GoogleDrivePort } from '../../domain/ports/google-drive.port';
import { GoogleFilesUseCases } from './google-files.use-cases';

export const DOC_READ_LIMIT = 20000;

export interface ReplacementInput {
    find: string;
    replace: string;
    matchCase?: boolean;
}

export interface CreateDocInput {
    title: string;
    html?: string;
    templateKey?: string;
    replacements?: ReplacementInput[];
}

/** Google Docs: создание (HTML или шаблон), перезапись, замены, чтение. */
@Injectable()
export class GoogleDocsUseCases {
    constructor(
        private readonly drive: GoogleDrivePort,
        private readonly docs: GoogleDocsPort,
        private readonly files: GoogleFilesUseCases,
        private readonly catalog: TemplateCatalog,
    ) {}

    async create(ctx: AgentRunContext, input: CreateDocInput): Promise<GoogleFile> {
        const hasHtml = input.html !== undefined;
        const hasTemplate = input.templateKey !== undefined;
        if (hasHtml === hasTemplate)
            throw new InvalidRemoteSpecError('Укажите либо html, либо templateKey (но не оба)');
        const replacements = (input.replacements ?? []).map((r) => TextReplacement.of(r));
        const binding = ChatBinding.of({
            threadId: ctx.threadId,
            userId: ctx.userId,
            kind: 'document',
        });

        if (input.html !== undefined) {
            const html = DocHtml.of(input.html);
            return this.drive.createFromContent({
                title: input.title,
                kind: 'document',
                content: Buffer.from(html.value, 'utf8'),
                contentMime: 'text/html',
                binding,
            });
        }
        const template = this.catalog.find(input.templateKey ?? '', 'document');
        const copy = await this.drive.copyTemplate({ template, title: input.title, binding });
        if (replacements.length === 0) return copy;
        await this.docs.replaceAll({ id: copy.id, replacements });
        return this.drive.get(copy.id);
    }

    /** Перезапись содержимого тем же `fileId`. */
    async rewrite(ctx: AgentRunContext, id: string, html: string): Promise<GoogleFile> {
        const file = await this.files.loadForEdit(ctx, id, 'document');
        const doc = DocHtml.of(html);
        return this.drive.replaceContent({
            id: file.id,
            content: Buffer.from(doc.value, 'utf8'),
            contentMime: 'text/html',
        });
    }

    async replace(
        ctx: AgentRunContext,
        id: string,
        replacements: ReplacementInput[],
    ): Promise<{ occurrences: number }> {
        const file = await this.files.loadForEdit(ctx, id, 'document');
        return this.docs.replaceAll({
            id: file.id,
            replacements: replacements.map((r) => TextReplacement.of(r)),
        });
    }

    async read(
        ctx: AgentRunContext,
        id: string,
        offset = 0,
    ): Promise<{ text: string; nextOffset?: number }> {
        const file = await this.files.loadOfKind(ctx, id, 'document');
        return this.docs.readText({ id: RemoteFileId.of(file.id), offset, limit: DOC_READ_LIMIT });
    }
}
