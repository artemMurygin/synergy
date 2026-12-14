/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument, @typescript-eslint/explicit-function-return-type -- двойники Google API */
import { describe, expect, it } from 'vitest';
import { RemoteFileId } from '../../../domain/google/remote-file-id';
import { SlideOperation } from '../../../domain/google/slide-operations';
import {
    GoogleSlidesAdapter,
    type SlidesClient,
} from '../../../infrastructure/google/google-slides.adapter';

const id = RemoteFileId.of('pres1');
const retry = { maxRetries: 0, sleep: () => Promise.resolve() };
const op = (input: unknown) => SlideOperation.of(input);

const shape = (objectId: string, type: string, text?: string, index?: number) => ({
    objectId,
    shape: {
        placeholder: { type, ...(index === undefined ? {} : { index }) },
        ...(text === undefined ? {} : { text: { textElements: [{ textRun: { content: text } }] } }),
    },
});

const presentation = {
    pageSize: {
        width: { magnitude: 9144000, unit: 'EMU' },
        height: { magnitude: 5143500, unit: 'EMU' },
    },
    layouts: [
        {
            objectId: 'layA',
            layoutProperties: { name: 'TITLE_AND_BODY', displayName: 'Title and body' },
            pageElements: [],
        },
        {
            objectId: 'layCustom',
            layoutProperties: { name: 'CUSTOM_1', displayName: 'Фирменный' },
            pageElements: [shape('lt', 'TITLE'), shape('lb', 'BODY', undefined, 1)],
        },
    ],
    slides: [
        {
            objectId: 's1',
            slideProperties: { layoutObjectId: 'layA' },
            pageElements: [shape('s1t', 'TITLE', 'Привет {{x}}\n'), { objectId: 'img', image: {} }],
        },
        {
            objectId: 's2',
            slideProperties: { layoutObjectId: 'layCustom' },
            pageElements: [
                { objectId: 'ch', sheetsChart: {} },
                { objectId: 'grp', elementGroup: { children: [{ objectId: 'img2', image: {} }] } },
            ],
        },
        { objectId: 's3', slideProperties: { layoutObjectId: 'layA' }, pageElements: [] },
    ],
};

function setup(extra: { fetchFn?: typeof fetch } = {}) {
    const batches: any[] = [];
    const thumbs: any[] = [];
    const client = {
        presentations: {
            get: () => Promise.resolve({ data: presentation }),
            batchUpdate: (params: any) => {
                batches.push(params);
                return Promise.resolve({ data: { replies: [] } });
            },
            pages: {
                getThumbnail: (params: any) => {
                    thumbs.push(params);
                    return Promise.resolve({ data: { contentUrl: 'https://img/x.png' } });
                },
            },
        },
    } as unknown as SlidesClient;
    return {
        adapter: new GoogleSlidesAdapter({ slides: client, retry, ...extra }),
        batches,
        thumbs,
    };
}

const requestsOf = (batches: any[]): any[] => batches[0].requestBody.requests;
const kindOf = (r: any) => Object.keys(r)[0];

describe('GoogleSlidesAdapter.apply', () => {
    it('insertSlide с predefinedLayout: createSlide, placeholderIdMappings и insertText', async () => {
        const { adapter, batches } = setup();
        const result = await adapter.apply({
            id,
            images: new Map(),
            operations: [
                op({
                    type: 'insertSlide',
                    position: 2,
                    slide: { layout: 'TITLE_AND_BODY', title: 'Заголовок', body: ['a', 'b'] },
                }),
            ],
        });
        expect(batches).toHaveLength(1);
        const requests = requestsOf(batches);
        expect(kindOf(requests[0])).toBe('createSlide');
        const create = requests[0].createSlide;
        expect(create.insertionIndex).toBe(1);
        expect(create.slideLayoutReference).toEqual({ predefinedLayout: 'TITLE_AND_BODY' });
        expect(create.placeholderIdMappings).toEqual([
            { layoutPlaceholder: { type: 'TITLE', index: 0 }, objectId: expect.any(String) },
            { layoutPlaceholder: { type: 'BODY', index: 0 }, objectId: expect.any(String) },
        ]);
        const [titleMap, bodyMap] = create.placeholderIdMappings;
        const inserts = requests.filter((r) => kindOf(r) === 'insertText').map((r) => r.insertText);
        expect(inserts).toEqual([
            { objectId: titleMap.objectId, text: 'Заголовок', insertionIndex: 0 },
            { objectId: bodyMap.objectId, text: 'a\nb', insertionIndex: 0 },
        ]);
        expect(result.changedSlideIds).toEqual([create.objectId]);
    });

    it('insertSlide с макетом шаблона: layoutId по имени и отображение плейсхолдеров макета', async () => {
        const { adapter, batches } = setup();
        await adapter.apply({
            id,
            images: new Map(),
            operations: [
                op({
                    type: 'insertSlide',
                    position: 1,
                    slide: { layout: { templateLayout: 'Фирменный' }, title: 'T', body: ['x'] },
                }),
            ],
        });
        const create = requestsOf(batches)[0].createSlide;
        expect(create.slideLayoutReference).toEqual({ layoutId: 'layCustom' });
        expect(create.placeholderIdMappings).toEqual([
            { layoutPlaceholder: { type: 'TITLE', index: 0 }, objectId: expect.any(String) },
            { layoutPlaceholder: { type: 'BODY', index: 1 }, objectId: expect.any(String) },
        ]);
    });

    it('неизвестный макет шаблона — InvalidRemoteSpecError', async () => {
        const { adapter } = setup();
        await expect(
            adapter.apply({
                id,
                images: new Map(),
                operations: [
                    op({
                        type: 'insertSlide',
                        position: 1,
                        slide: { layout: { templateLayout: 'Нет' } },
                    }),
                ],
            }),
        ).rejects.toThrow(/Нет/);
    });

    it('элементы: createShape/createImage/createSheetsChart с размерами в EMU', async () => {
        const { adapter, batches } = setup();
        await adapter.apply({
            id,
            images: new Map([['pic.png', 'https://drive/pic']]),
            operations: [
                op({
                    type: 'insertSlide',
                    position: 1,
                    slide: {
                        layout: 'BLANK',
                        elements: [
                            {
                                type: 'textBox',
                                text: 'Hi',
                                fontSize: 18,
                                box: { x: 0.1, y: 0.2, width: 0.5, height: 0.25 },
                            },
                            {
                                type: 'image',
                                fileName: 'pic.png',
                                box: { x: 0, y: 0, width: 0.5, height: 0.5 },
                            },
                            {
                                type: 'sheetsChart',
                                fileId: 'sh1',
                                chartId: 42,
                                box: { x: 0.5, y: 0.5, width: 0.5, height: 0.5 },
                            },
                        ],
                    },
                }),
            ],
        });
        const requests = requestsOf(batches);
        const shapeReq = requests.find((r) => kindOf(r) === 'createShape').createShape;
        expect(shapeReq.shapeType).toBe('TEXT_BOX');
        expect(shapeReq.elementProperties.size).toEqual({
            width: { magnitude: 4572000, unit: 'EMU' },
            height: { magnitude: 1285875, unit: 'EMU' },
        });
        expect(shapeReq.elementProperties.transform).toMatchObject({
            translateX: 914400,
            translateY: 1028700,
            unit: 'EMU',
        });
        const textReq = requests.find((r) => kindOf(r) === 'insertText').insertText;
        expect(textReq).toMatchObject({ objectId: shapeReq.objectId, text: 'Hi' });
        const style = requests.find((r) => kindOf(r) === 'updateTextStyle').updateTextStyle;
        expect(style.style.fontSize).toEqual({ magnitude: 18, unit: 'PT' });
        expect(requests.find((r) => kindOf(r) === 'createImage').createImage.url).toBe(
            'https://drive/pic',
        );
        const chart = requests.find((r) => kindOf(r) === 'createSheetsChart').createSheetsChart;
        expect(chart).toMatchObject({ spreadsheetId: 'sh1', chartId: 42, linkingMode: 'LINKED' });
    });

    it('изображение без загруженного файла — InvalidRemoteSpecError', async () => {
        const { adapter } = setup();
        await expect(
            adapter.apply({
                id,
                images: new Map(),
                operations: [
                    op({
                        type: 'insertSlide',
                        position: 1,
                        slide: {
                            layout: 'BLANK',
                            elements: [
                                {
                                    type: 'image',
                                    fileName: 'x.png',
                                    box: { x: 0, y: 0, width: 1, height: 1 },
                                },
                            ],
                        },
                    }),
                ],
            }),
        ).rejects.toThrow(/x\.png/);
    });

    it('deleteSlide, moveSlide и replaceText по номерам слайдов', async () => {
        const { adapter, batches } = setup();
        const result = await adapter.apply({
            id,
            images: new Map(),
            operations: [
                op({ type: 'deleteSlide', slideNumber: 3 }),
                op({ type: 'moveSlide', from: 1, to: 2 }),
                op({
                    type: 'replaceText',
                    find: 'Привет',
                    replace: 'Пока',
                    matchCase: true,
                    slideNumber: 2,
                }),
            ],
        });
        const requests = requestsOf(batches);
        expect(requests[0]).toEqual({ deleteObject: { objectId: 's3' } });
        expect(requests[1]).toEqual({
            updateSlidesPosition: { slideObjectIds: ['s1'], insertionIndex: 2 },
        });
        expect(requests[2]).toEqual({
            replaceAllText: {
                containsText: { text: 'Привет', matchCase: true },
                replaceText: 'Пока',
                pageObjectIds: ['s1'],
            },
        });
        expect(result.changedSlideIds).toEqual(['s1']);
    });

    it('replaceText без слайда: затронутые слайды определяются по тексту', async () => {
        const { adapter, batches } = setup();
        const result = await adapter.apply({
            id,
            images: new Map(),
            operations: [
                op({ type: 'replaceText', find: '{{x}}', replace: 'v', matchCase: false }),
            ],
        });
        expect(requestsOf(batches)[0].replaceAllText).not.toHaveProperty('pageObjectIds');
        expect(result.changedSlideIds).toEqual(['s1']);
    });

    it('replaceSlide создаёт новый слайд на месте старого и удаляет старый', async () => {
        const { adapter, batches } = setup();
        const result = await adapter.apply({
            id,
            images: new Map(),
            operations: [
                op({
                    type: 'replaceSlide',
                    slideNumber: 2,
                    slide: { layout: 'TITLE_ONLY', title: 'N' },
                }),
            ],
        });
        const requests = requestsOf(batches);
        expect(requests[0].createSlide.insertionIndex).toBe(1);
        expect(requests.at(-1)).toEqual({ deleteObject: { objectId: 's2' } });
        expect(result.changedSlideIds).toEqual([requests[0].createSlide.objectId]);
    });

    it('номер слайда вне диапазона — InvalidRemoteSpecError', async () => {
        const { adapter, batches } = setup();
        await expect(
            adapter.apply({
                id,
                images: new Map(),
                operations: [op({ type: 'deleteSlide', slideNumber: 9 })],
            }),
        ).rejects.toThrow(/9/);
        expect(batches).toHaveLength(0);
    });
});

describe('GoogleSlidesAdapter.read', () => {
    it('отдаёт номер, objectId, макет, текст, изображения и диаграммы', async () => {
        const { adapter } = setup();
        const result = await adapter.read(id);
        expect(result).toEqual([
            {
                number: 1,
                objectId: 's1',
                layout: 'Title and body',
                text: 'Привет {{x}}',
                hasImages: true,
                hasCharts: false,
            },
            {
                number: 2,
                objectId: 's2',
                layout: 'Фирменный',
                text: '',
                hasImages: true,
                hasCharts: true,
            },
            {
                number: 3,
                objectId: 's3',
                layout: 'Title and body',
                text: '',
                hasImages: false,
                hasCharts: false,
            },
        ]);
    });
});

describe('GoogleSlidesAdapter.thumbnail', () => {
    it('getThumbnail LARGE PNG и загрузка contentUrl', async () => {
        const fetched: string[] = [];
        const fetchFn = ((url: string) => {
            fetched.push(url);
            return Promise.resolve(new Response(new Uint8Array([9, 8, 7])));
        }) as unknown as typeof fetch;
        const { adapter, thumbs } = setup({ fetchFn });
        const png = await adapter.thumbnail({ id, slideObjectId: 's2' });
        expect([...png]).toEqual([9, 8, 7]);
        expect(thumbs[0]).toMatchObject({
            presentationId: 'pres1',
            pageObjectId: 's2',
            'thumbnailProperties.thumbnailSize': 'LARGE',
            'thumbnailProperties.mimeType': 'PNG',
        });
        expect(fetched).toEqual(['https://img/x.png']);
    });
});
