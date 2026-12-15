import { Inject, Injectable } from '@nestjs/common';
import type { AgentRunContext } from '../../../shared/agent-capability';
import type { EditOutcome } from '../domain/edit-outcome';
import { WorkspaceError, WorkspaceErrorCode } from '../domain/errors';
import { ImageResizerPort } from '../domain/ports/image-resizer.port';
import { PresentationPort, type PresentationImage } from '../domain/ports/presentation.port';
import { WorkspaceStoragePort } from '../domain/ports/workspace-storage.port';
import {
    PptxEditOperation,
    type PptxEditOperationInput,
} from '../domain/presentation/pptx-edit-operation';
import { PresentationPlanner, type ImageSize } from '../domain/presentation/presentation-planner';
import type { PresentationText } from '../domain/presentation/presentation-text';
import { PresentationTheme } from '../domain/presentation/presentation-theme';
import { SlideElement, type SlideElementInput } from '../domain/presentation/slide-element';
import type { SlideTemplate } from '../domain/presentation/slide-template';
import { WorkspaceFileName } from '../domain/workspace-file-name';
import { VerificationLedgers } from './verification-ledgers';
import { WorkspaceFactory } from './workspace-factory';

export interface PresentationSettings {
    /** Тема оформления из настроек модуля. */
    readonly theme: PresentationTheme;
    /** Лимит текста в одном ответе `pptx_read`. */
    readonly readMaxChars: number;
}

export const PRESENTATION_SETTINGS = Symbol('PRESENTATION_SETTINGS');

export interface SlideInput {
    readonly template?: SlideTemplate;
    readonly elements: readonly SlideElementInput[];
    readonly notes?: string;
}

export interface CreatedPresentation {
    readonly name: string;
    readonly slides: number;
    readonly sizeBytes: number;
}

const IMAGE_MEDIA_TYPES: Readonly<Record<string, string>> = Object.freeze({
    png: 'image/png',
    jpeg: 'image/jpeg',
});

/**
 * Создание, чтение и точечная правка pptx в рабочей папке запуска. Раскладку и подгонку текста
 * считает домен (`PresentationPlanner`), файл строит `PresentationPort`; агент задаёт только содержимое.
 */
@Injectable()
export class PresentationUseCases {
    constructor(
        private readonly factory: WorkspaceFactory,
        private readonly storage: WorkspaceStoragePort,
        private readonly presentation: PresentationPort,
        private readonly resizer: ImageResizerPort,
        private readonly planner: PresentationPlanner,
        private readonly ledgers: VerificationLedgers,
        @Inject(PRESENTATION_SETTINGS) private readonly settings: PresentationSettings,
    ) {}

    async create(
        ctx: AgentRunContext,
        input: { name: string; slides: readonly SlideInput[] },
    ): Promise<CreatedPresentation> {
        const name = pptxName(input.name);
        this.ledgers.for(ctx).assertEditable(name.value);

        const slides = input.slides.map((slide) => ({
            ...(slide.template === undefined ? {} : { template: slide.template }),
            elements: slide.elements.map((element) => SlideElement.of(element)),
            ...(slide.notes === undefined ? {} : { notes: slide.notes }),
        }));
        const images = await this.loadImages(ctx, imageNamesOf(slides));
        const imageSizes = new Map<string, ImageSize>(
            [...images].map(([key, image]) => [
                key,
                { widthPx: image.widthPx, heightPx: image.heightPx },
            ]),
        );
        const plan = this.planner.plan({ slides, theme: this.settings.theme, imageSizes });
        const data = await this.presentation.create({
            plan,
            theme: this.settings.theme,
            images: new Map([...images].map(([key, image]) => [key, image.file])),
        });

        await this.save(ctx, name, data);
        return { name: name.value, slides: plan.slides.length, sizeBytes: data.length };
    }

    async read(
        ctx: AgentRunContext,
        input: { name: string; fromSlide?: number },
    ): Promise<PresentationText> {
        const name = pptxName(input.name);
        const file = await this.load(ctx, name);
        return this.presentation.read({
            file,
            fromSlide: input.fromSlide ?? 1,
            maxChars: this.settings.readMaxChars,
        });
    }

    /** Точечная правка пачкой: файл меняется на месте целиком или не меняется совсем. */
    async edit(
        ctx: AgentRunContext,
        input: { name: string; operations: readonly PptxEditOperationInput[] },
    ): Promise<EditOutcome> {
        const operations = PptxEditOperation.all(input.operations);
        const name = pptxName(input.name);
        this.ledgers.for(ctx).assertEditable(name.value);
        const edited = await this.presentation.edit({
            file: await this.load(ctx, name),
            operations,
        });
        await this.save(ctx, name, edited.file);
        return edited.outcome;
    }

    private async load(ctx: AgentRunContext, name: WorkspaceFileName): Promise<Buffer> {
        if (!this.factory.forRun(ctx).has(name)) throw notFound(name);
        return this.storage.read(this.factory.workspaceIdOf(ctx), name);
    }

    /** Читает изображения слайдов из рабочей папки; допустимы только png и jpeg. */
    private async loadImages(
        ctx: AgentRunContext,
        names: readonly WorkspaceFileName[],
    ): Promise<Map<string, ImageSize & { file: PresentationImage }>> {
        const result = new Map<string, ImageSize & { file: PresentationImage }>();
        for (const name of names) {
            const data = await this.load(ctx, name);
            const meta = await this.resizer.metadata(data).catch(() => undefined);
            const mediaType =
                meta !== undefined && Object.hasOwn(IMAGE_MEDIA_TYPES, meta.format)
                    ? IMAGE_MEDIA_TYPES[meta.format]
                    : undefined;
            if (meta === undefined || mediaType === undefined) {
                throw new WorkspaceError(
                    WorkspaceErrorCode.UnsupportedKind,
                    `Изображение «${name.value}» не подходит: поддерживаются только png и jpeg`,
                );
            }
            const { widthPx, heightPx } = meta;
            result.set(name.value, { widthPx, heightPx, file: { mediaType, data } });
        }
        return result;
    }

    /** Записывает файл с учётом лимитов папки; при сбое записи учёт возвращается к прежнему. */
    private async save(ctx: AgentRunContext, name: WorkspaceFileName, data: Buffer): Promise<void> {
        const workspace = this.factory.forRun(ctx);
        const previousSize = workspace.has(name) ? workspace.sizeOf(name) : undefined;
        if (previousSize === undefined) workspace.reserve(name, data.length);
        else workspace.resize(name, data.length);
        try {
            await this.storage.write(this.factory.workspaceIdOf(ctx), name, data);
        } catch (error) {
            if (previousSize === undefined) workspace.release(name);
            else workspace.resize(name, previousSize);
            throw error;
        }
    }
}

function imageNamesOf(
    slides: readonly { readonly elements: readonly SlideElement[] }[],
): WorkspaceFileName[] {
    const names = new Map<string, WorkspaceFileName>();
    for (const slide of slides) {
        for (const element of slide.elements) {
            if (element.kind === 'image') names.set(element.fileName.value, element.fileName);
        }
    }
    return [...names.values()];
}

function pptxName(raw: string): WorkspaceFileName {
    const name = WorkspaceFileName.of(raw);
    if (!name.value.toLowerCase().endsWith('.pptx')) {
        throw new WorkspaceError(
            WorkspaceErrorCode.NotPptx,
            `Ожидался pptx, а файл «${name.value}» имеет другое расширение`,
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
