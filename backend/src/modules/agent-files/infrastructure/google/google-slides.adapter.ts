import type { slides_v1 } from 'googleapis/build/src/apis/slides';
import { randomUUID } from 'node:crypto';
import { InvalidRemoteSpecError, RemoteServiceUnavailableError } from '../../domain/errors';
import { NormalizedSlideBox } from '../../domain/google/normalized-slide-box';
import type { RemoteFileId } from '../../domain/google/remote-file-id';
import type {
    SlideElement,
    SlideLayoutName,
    SlideOperation,
    SlideSpec,
} from '../../domain/google/slide-operations';
import { GoogleSlidesPort, type SlideSummary } from '../../domain/ports/google-slides.port';
import { GOOGLE_EXPENSIVE_READS, withGoogleRetry, type GoogleRetryOptions } from './google-retry';

export type SlidesClient = Pick<slides_v1.Slides, 'presentations'>;

export interface GoogleSlidesAdapterOptions {
    slides: SlidesClient;
    retry: GoogleRetryOptions;
    fetchFn?: typeof fetch;
}

type Request = slides_v1.Schema$Request;
interface PlaceholderSlot {
    type: string;
    index: number;
}

const DEFAULT_PAGE = { width: 9144000, height: 5143500 };

/** Плейсхолдеры предопределённых макетов: заголовок и колонки тела. */
const PREDEFINED: Record<
    SlideLayoutName,
    { title: PlaceholderSlot | null; body: PlaceholderSlot[] }
> = {
    TITLE: {
        title: { type: 'CENTERED_TITLE', index: 0 },
        body: [{ type: 'SUBTITLE', index: 0 }],
    },
    TITLE_AND_BODY: { title: { type: 'TITLE', index: 0 }, body: [{ type: 'BODY', index: 0 }] },
    SECTION_HEADER: { title: { type: 'TITLE', index: 0 }, body: [{ type: 'BODY', index: 0 }] },
    TITLE_AND_TWO_COLUMNS: {
        title: { type: 'TITLE', index: 0 },
        body: [
            { type: 'BODY', index: 0 },
            { type: 'BODY', index: 1 },
        ],
    },
    BIG_NUMBER: { title: { type: 'TITLE', index: 0 }, body: [{ type: 'BODY', index: 0 }] },
    TITLE_ONLY: { title: { type: 'TITLE', index: 0 }, body: [] },
    BLANK: { title: null, body: [] },
};

function fail(message: string): never {
    throw new InvalidRemoteSpecError(message);
}

const emu = (magnitude: number): slides_v1.Schema$Dimension => ({ magnitude, unit: 'EMU' });

function newObjectId(prefix: string): string {
    return `${prefix}_${randomUUID().replaceAll('-', '')}`;
}

function pageSizeOf(presentation: slides_v1.Schema$Presentation): {
    width: number;
    height: number;
} {
    return {
        width: presentation.pageSize?.width?.magnitude ?? DEFAULT_PAGE.width,
        height: presentation.pageSize?.height?.magnitude ?? DEFAULT_PAGE.height,
    };
}

function elementsOf(page: slides_v1.Schema$Page): slides_v1.Schema$PageElement[] {
    const result: slides_v1.Schema$PageElement[] = [];
    const walk = (items: slides_v1.Schema$PageElement[] | undefined): void => {
        for (const item of items ?? []) {
            result.push(item);
            walk(item.elementGroup?.children ?? undefined);
        }
    };
    walk(page.pageElements ?? undefined);
    return result;
}

function textOf(page: slides_v1.Schema$Page): string {
    const parts: string[] = [];
    for (const element of elementsOf(page)) {
        const runs = element.shape?.text?.textElements ?? [];
        const text = runs.map((run) => run.textRun?.content ?? '').join('');
        if (text.trim() !== '') parts.push(text.trim());
    }
    return parts.join('\n');
}

function layoutName(
    presentation: slides_v1.Schema$Presentation,
    slide: slides_v1.Schema$Page,
): string {
    const layoutId = slide.slideProperties?.layoutObjectId;
    const layout = (presentation.layouts ?? []).find((item) => item.objectId === layoutId);
    return layout?.layoutProperties?.displayName ?? layout?.layoutProperties?.name ?? '';
}

interface TemplateLayout {
    id: string;
    title: PlaceholderSlot | null;
    body: PlaceholderSlot[];
}

function findTemplateLayout(
    presentation: slides_v1.Schema$Presentation,
    name: string,
): TemplateLayout {
    const layout = (presentation.layouts ?? []).find(
        (item) =>
            item.layoutProperties?.displayName === name || item.layoutProperties?.name === name,
    );
    if (layout?.objectId === undefined || layout.objectId === null || layout.objectId === '')
        return fail(`Макет «${name}» не найден в шаблоне презентации`);
    let title: PlaceholderSlot | null = null;
    const body: PlaceholderSlot[] = [];
    for (const element of layout.pageElements ?? []) {
        const placeholder = element.shape?.placeholder;
        if (placeholder?.type === undefined || placeholder.type === null || placeholder.type === '')
            continue;
        const slot = { type: placeholder.type, index: placeholder.index ?? 0 };
        if (placeholder.type === 'TITLE' || placeholder.type === 'CENTERED_TITLE') title ??= slot;
        else if (placeholder.type === 'BODY' || placeholder.type === 'SUBTITLE') body.push(slot);
    }
    body.sort((a, b) => a.index - b.index);
    return { id: layout.objectId, title, body };
}

/** Адаптер Google Slides: `presentations.batchUpdate`, чтение и миниатюры. */
export class GoogleSlidesAdapter extends GoogleSlidesPort {
    constructor(private readonly options: GoogleSlidesAdapterOptions) {
        super();
    }

    private call<T>(action: () => Promise<T>): Promise<T> {
        return withGoogleRetry(action, this.options.retry);
    }

    private async fetchPresentation(id: RemoteFileId): Promise<slides_v1.Schema$Presentation> {
        const response = await this.call(() =>
            this.options.slides.presentations.get({ presentationId: id }),
        );
        return response.data;
    }

    async apply(input: {
        id: RemoteFileId;
        operations: SlideOperation[];
        images: Map<string, string>;
    }): Promise<{ changedSlideIds: string[] }> {
        if (input.operations.length === 0) return { changedSlideIds: [] };
        const presentation = await this.fetchPresentation(input.id);
        const page = pageSizeOf(presentation);
        const slidePages = presentation.slides ?? [];
        const order = slidePages.map((slide) => slide.objectId ?? '');
        const texts = new Map(slidePages.map((slide) => [slide.objectId ?? '', textOf(slide)]));
        const requests: Request[] = [];
        const changed = new Set<string>();

        const slideAt = (number: number, size = order.length): string => {
            if (number < 1 || number > size)
                return fail(
                    `Слайда с номером ${String(number)} нет (в презентации слайдов: ${String(size)})`,
                );
            return order[number - 1];
        };

        const buildSlide = (spec: SlideSpec, index: number): string => {
            const slideId = newObjectId('slide');
            const layout = spec.layout;
            const slots =
                typeof layout === 'string'
                    ? PREDEFINED[layout]
                    : findTemplateLayout(presentation, layout.templateLayout);
            const titleId = newObjectId('title');
            const bodyIds = slots.body.map(() => newObjectId('body'));
            const mappings: slides_v1.Schema$LayoutPlaceholderIdMapping[] = [];
            if (spec.title !== undefined) {
                if (!slots.title) return fail('В выбранном макете нет места для заголовка');
                mappings.push({ layoutPlaceholder: slots.title, objectId: titleId });
            }
            const bodyChunks: string[] = [];
            if (spec.body !== undefined && spec.body.length > 0) {
                if (slots.body.length === 0)
                    return fail('В выбранном макете нет места для основного текста');
                const columns = slots.body.length;
                const perColumn = Math.ceil(spec.body.length / columns);
                for (let i = 0; i < columns; i += 1) {
                    const chunk = spec.body.slice(i * perColumn, (i + 1) * perColumn);
                    if (chunk.length > 0) {
                        mappings.push({ layoutPlaceholder: slots.body[i], objectId: bodyIds[i] });
                        bodyChunks.push(chunk.join('\n'));
                    }
                }
            }
            requests.push({
                createSlide: {
                    objectId: slideId,
                    insertionIndex: index,
                    slideLayoutReference:
                        typeof layout === 'string'
                            ? { predefinedLayout: layout }
                            : { layoutId: (slots as TemplateLayout).id },
                    ...(mappings.length > 0 ? { placeholderIdMappings: mappings } : {}),
                },
            });
            if (spec.title !== undefined)
                requests.push({
                    insertText: { objectId: titleId, text: spec.title, insertionIndex: 0 },
                });
            bodyChunks.forEach((text, i) =>
                requests.push({ insertText: { objectId: bodyIds[i], text, insertionIndex: 0 } }),
            );
            for (const element of spec.elements)
                this.pushElement(requests, slideId, element, page, input.images);
            changed.add(slideId);
            return slideId;
        };

        for (const op of input.operations) {
            switch (op.type) {
                case 'insertSlide': {
                    const index = Math.min(op.position - 1, order.length);
                    const slideId = buildSlide(op.slide, index);
                    order.splice(index, 0, slideId);
                    texts.set(slideId, '');
                    break;
                }
                case 'replaceSlide': {
                    const oldId = slideAt(op.slideNumber);
                    const index = op.slideNumber - 1;
                    const slideId = buildSlide(op.slide, index);
                    requests.push({ deleteObject: { objectId: oldId } });
                    order.splice(index, 1, slideId);
                    changed.delete(oldId);
                    texts.set(slideId, '');
                    break;
                }
                case 'deleteSlide': {
                    const slideId = slideAt(op.slideNumber);
                    requests.push({ deleteObject: { objectId: slideId } });
                    order.splice(op.slideNumber - 1, 1);
                    changed.delete(slideId);
                    break;
                }
                case 'moveSlide': {
                    const slideId = slideAt(op.from);
                    slideAt(op.to);
                    requests.push({
                        updateSlidesPosition: {
                            slideObjectIds: [slideId],
                            insertionIndex: op.from < op.to ? op.to : op.to - 1,
                        },
                    });
                    order.splice(op.from - 1, 1);
                    order.splice(op.to - 1, 0, slideId);
                    changed.add(slideId);
                    break;
                }
                case 'replaceText': {
                    const target =
                        op.slideNumber === undefined ? undefined : slideAt(op.slideNumber);
                    requests.push({
                        replaceAllText: {
                            containsText: { text: op.find, matchCase: op.matchCase },
                            replaceText: op.replace,
                            ...(target === undefined ? {} : { pageObjectIds: [target] }),
                        },
                    });
                    const needle = op.matchCase ? op.find : op.find.toLowerCase();
                    const scope = target === undefined ? order : [target];
                    for (const slideId of scope) {
                        const text = texts.get(slideId) ?? '';
                        if ((op.matchCase ? text : text.toLowerCase()).includes(needle))
                            changed.add(slideId);
                    }
                    break;
                }
            }
        }

        if (requests.length > 0)
            await this.call(() =>
                this.options.slides.presentations.batchUpdate({
                    presentationId: input.id,
                    requestBody: { requests },
                }),
            );
        return { changedSlideIds: order.filter((slideId) => changed.has(slideId)) };
    }

    private pushElement(
        requests: Request[],
        pageObjectId: string,
        element: SlideElement,
        page: { width: number; height: number },
        images: Map<string, string>,
    ): void {
        const box = NormalizedSlideBox.toEmu(element.box, page);
        const elementProperties: slides_v1.Schema$PageElementProperties = {
            pageObjectId,
            size: { width: emu(box.width), height: emu(box.height) },
            transform: {
                scaleX: 1,
                scaleY: 1,
                translateX: box.x,
                translateY: box.y,
                unit: 'EMU',
            },
        };
        const objectId = newObjectId('el');
        switch (element.type) {
            case 'textBox':
                requests.push({
                    createShape: { objectId, shapeType: 'TEXT_BOX', elementProperties },
                });
                requests.push({ insertText: { objectId, text: element.text, insertionIndex: 0 } });
                if (element.fontSize !== undefined)
                    requests.push({
                        updateTextStyle: {
                            objectId,
                            textRange: { type: 'ALL' },
                            style: { fontSize: { magnitude: element.fontSize, unit: 'PT' } },
                            fields: 'fontSize',
                        },
                    });
                break;
            case 'image': {
                const url = images.get(element.fileName.value);
                if (url === undefined)
                    return fail(`Изображение «${element.fileName.value}» не загружено для вставки`);
                requests.push({ createImage: { objectId, url, elementProperties } });
                break;
            }
            case 'sheetsChart':
                requests.push({
                    createSheetsChart: {
                        objectId,
                        spreadsheetId: element.fileId,
                        chartId: element.chartId,
                        linkingMode: 'LINKED',
                        elementProperties,
                    },
                });
                break;
        }
    }

    async read(id: RemoteFileId): Promise<SlideSummary[]> {
        const presentation = await this.fetchPresentation(id);
        return (presentation.slides ?? []).map((slide, index) => {
            const elements = elementsOf(slide);
            return {
                number: index + 1,
                objectId: slide.objectId ?? '',
                layout: layoutName(presentation, slide),
                text: textOf(slide),
                hasImages: elements.some((element) => element.image !== undefined),
                hasCharts: elements.some((element) => element.sheetsChart !== undefined),
            };
        });
    }

    async thumbnail(input: { id: RemoteFileId; slideObjectId: string }): Promise<Buffer> {
        return GOOGLE_EXPENSIVE_READS.run(async () => {
            const response = await this.call(() =>
                this.options.slides.presentations.pages.getThumbnail({
                    presentationId: input.id,
                    pageObjectId: input.slideObjectId,
                    'thumbnailProperties.thumbnailSize': 'LARGE',
                    'thumbnailProperties.mimeType': 'PNG',
                }),
            );
            const url = response.data.contentUrl;
            if (url === undefined || url === null || url === '')
                throw new RemoteServiceUnavailableError('Google не вернул миниатюру слайда');
            const doFetch = this.options.fetchFn ?? fetch;
            return this.call(async () => {
                const result = await doFetch(url);
                if (!result.ok)
                    throw Object.assign(new Error('thumbnail download failed'), {
                        code: result.status,
                    });
                return Buffer.from(await result.arrayBuffer());
            });
        });
    }
}
