import { Injectable, Optional } from '@nestjs/common';
import type { PinoLogger } from 'nestjs-pino';
import type { AgentRunContext } from '../../../../shared/agent-capability';
import { InvalidRemoteSpecError } from '../../domain/errors';
import { ChatBinding } from '../../domain/google/chat-binding';
import { TemplateCatalog } from '../../domain/google/document-template';
import type { GoogleFile } from '../../domain/google/google-file';
import type { SlideOperation, SlideSpec } from '../../domain/google/slide-operations';
import { GoogleDrivePort } from '../../domain/ports/google-drive.port';
import { GoogleSlidesPort } from '../../domain/ports/google-slides.port';
import { WorkspaceFileName } from '../../domain/workspace-file-name';
import { WorkspaceStoragePort } from '../../domain/ports/workspace-storage.port';
import { GoogleFilesUseCases } from './google-files.use-cases';
import { SlideChangeJournal } from './slide-change-journal';
import { WorkspaceFactory } from '../workspace-factory';

export interface CreateSlidesInput {
    title: string;
    templateKey?: string;
    slides: SlideSpec[];
}

interface LoadedImage {
    content: Buffer;
    mime: string;
}

const IMAGE_MIME: Partial<Record<string, string>> = {
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    gif: 'image/gif',
    webp: 'image/webp',
};

/** Google Slides: создание по SlideSpec[], правки, чтение. */
@Injectable()
export class GoogleSlidesUseCases {
    constructor(
        private readonly drive: GoogleDrivePort,
        private readonly slides: GoogleSlidesPort,
        private readonly files: GoogleFilesUseCases,
        private readonly catalog: TemplateCatalog,
        private readonly factory: WorkspaceFactory,
        private readonly storage: WorkspaceStoragePort,
        @Optional() private readonly journal?: SlideChangeJournal,
        @Optional() private readonly logger?: PinoLogger,
    ) {}

    async create(ctx: AgentRunContext, input: CreateSlidesInput): Promise<GoogleFile> {
        if (input.slides.length === 0) throw new InvalidRemoteSpecError('Нужен хотя бы один слайд');
        const template =
            input.templateKey === undefined
                ? undefined
                : this.catalog.find(input.templateKey, 'presentation');
        await this.assertChartsOwned(ctx, input.slides);
        const images = await this.loadImages(ctx, input.slides);

        const binding = ChatBinding.of({
            threadId: ctx.threadId,
            userId: ctx.userId,
            kind: 'presentation',
        });
        const created =
            template === undefined
                ? await this.drive.createEmpty({
                      title: input.title,
                      kind: 'presentation',
                      binding,
                  })
                : await this.drive.copyTemplate({ template, title: input.title, binding });

        // Новые слайды добавляются после исходных, затем исходные удаляются.
        const original = await this.slides.read(created.id);
        const operations: SlideOperation[] = input.slides.map((slide, index) => ({
            type: 'insertSlide',
            position: original.length + index + 1,
            slide,
        }));
        for (const _ of original) operations.push({ type: 'deleteSlide', slideNumber: 1 });

        await this.applyWithImages(created.id, operations, images);
        return this.drive.get(created.id);
    }

    async apply(
        ctx: AgentRunContext,
        id: string,
        operations: SlideOperation[],
    ): Promise<{ changedSlideNumbers: number[] }> {
        const file = await this.files.loadForEdit(ctx, id, 'presentation');
        const specs = operations.flatMap((op) =>
            op.type === 'insertSlide' || op.type === 'replaceSlide' ? [op.slide] : [],
        );
        await this.assertChartsOwned(ctx, specs);
        const images = await this.loadImages(ctx, specs);
        const { changedSlideIds } = await this.applyWithImages(file.id, operations, images);
        const summaries = await this.slides.read(file.id);
        this.journal?.record(ctx, file.id, changedSlideIds);
        const changed = new Set(changedSlideIds);
        return {
            changedSlideNumbers: summaries
                .filter((s) => changed.has(s.objectId))
                .map((s) => s.number)
                .sort((a, b) => a - b),
        };
    }

    async read(ctx: AgentRunContext, id: string): ReturnType<GoogleSlidesPort['read']> {
        const file = await this.files.loadOfKind(ctx, id, 'presentation');
        return this.slides.read(file.id);
    }

    /** `sheetsChart` допускает только таблицу этого чата. */
    private async assertChartsOwned(ctx: AgentRunContext, specs: SlideSpec[]): Promise<void> {
        const ids = new Set<string>();
        for (const spec of specs)
            for (const element of spec.elements)
                if (element.type === 'sheetsChart') ids.add(element.fileId);
        for (const id of ids) await this.files.loadOfKind(ctx, id, 'spreadsheet');
    }

    private async loadImages(
        ctx: AgentRunContext,
        specs: SlideSpec[],
    ): Promise<Map<string, LoadedImage>> {
        const names = new Map<string, WorkspaceFileName>();
        for (const spec of specs)
            for (const element of spec.elements)
                if (element.type === 'image') names.set(element.fileName.value, element.fileName);
        const loaded = new Map<string, LoadedImage>();
        if (names.size === 0) return loaded;
        this.factory.forRun(ctx);
        const workspaceId = this.factory.workspaceIdOf(ctx);
        for (const [key, name] of names) {
            const extension = key.slice(key.lastIndexOf('.') + 1).toLowerCase();
            const mime = IMAGE_MIME[extension];
            if (mime === undefined)
                throw new InvalidRemoteSpecError(
                    `Изображение «${key}» должно быть png, jpg, gif или webp`,
                );
            loaded.set(key, { content: await this.storage.read(workspaceId, name), mime });
        }
        return loaded;
    }

    /** Временные файлы Drive удаляются после вставки и при ошибке. */
    private async applyWithImages(
        id: GoogleFile['id'],
        operations: SlideOperation[],
        images: Map<string, LoadedImage>,
    ): Promise<{ changedSlideIds: string[] }> {
        const urls = new Map<string, string>();
        const temporary: GoogleFile['id'][] = [];
        try {
            for (const [name, image] of images) {
                const uploaded = await this.drive.uploadTemporaryImage({
                    name,
                    content: image.content,
                    mime: image.mime,
                });
                temporary.push(uploaded.id);
                urls.set(name, uploaded.url);
            }
            return await this.slides.apply({ id, operations, images: urls });
        } finally {
            const results = await Promise.allSettled(
                temporary.map((t) => this.drive.deleteFile(t)),
            );
            results.forEach((result, index) => {
                if (result.status === 'rejected')
                    // Файл временно открыт «по ссылке»: по записи в логе его можно найти и удалить вручную.
                    this.logger?.error(
                        { err: result.reason as unknown, fileId: temporary[index] },
                        'Temporary Google Drive image was not deleted',
                    );
            });
        }
    }
}
