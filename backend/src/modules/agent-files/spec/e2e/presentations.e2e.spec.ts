import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { DocumentIssue } from '../../domain/verification/document-issue';
import { buildE2e, PPTX_TYPE } from '../support/e2e-harness';

const slides = [
    {
        template: 'title',
        elements: [
            { kind: 'heading', text: 'Итоги квартала' },
            { kind: 'text', paragraphs: ['Отдел продаж'] },
        ],
    },
    {
        // свободная композиция: заголовок, диаграмма, три показателя, таблица
        elements: [
            {
                kind: 'heading',
                text: 'Динамика продаж',
                area: { col: 1, row: 1, colSpan: 12, rowSpan: 1 },
            },
            {
                kind: 'chart',
                type: 'bar',
                categories: ['Янв', 'Фев', 'Мар'],
                series: [{ name: 'Выручка', values: [10, 14, 18] }],
                area: { col: 1, row: 2, colSpan: 6, rowSpan: 3 },
            },
            {
                kind: 'metric',
                value: '42',
                label: 'сделки',
                area: { col: 7, row: 2, colSpan: 2, rowSpan: 1 },
            },
            {
                kind: 'metric',
                value: '18%',
                label: 'рост',
                area: { col: 9, row: 2, colSpan: 2, rowSpan: 1 },
            },
            {
                kind: 'metric',
                value: '5',
                label: 'клиентов',
                area: { col: 11, row: 2, colSpan: 2, rowSpan: 1 },
            },
            {
                kind: 'table',
                header: ['Месяц', 'Сумма'],
                rows: [
                    ['Янв', '10'],
                    ['Фев', '14'],
                ],
                area: { col: 7, row: 3, colSpan: 6, rowSpan: 3 },
            },
        ],
        notes: 'Показать динамику',
    },
];

const slideIssue = DocumentIssue.of({
    source: 'visual',
    kind: 'overlap',
    page: 2,
    location: null,
    description: 'диаграмма перекрывает таблицу',
});

describe('специалист по презентациям: сквозные сценарии', () => {
    it('сборка, замечание по слайду 2, пересборка, принятие и публикация pptx', async () => {
        const s = buildE2e();
        s.rasterizer.setTexts(['Итоги квартала', 'Динамика продаж']);

        const created = JSON.parse(
            await s.presentationTools.pptx_create.invoke({ name: 'deck.pptx', slides }),
        ) as { slides: number };
        expect(created.slides).toBe(2);

        expect(await s.presentationTools.publish_file.invoke({ name: 'deck.pptx' })).toContain(
            'требует проверки',
        );

        s.review.issues = [slideIssue];
        const first = await s.presentationTools.file_verify.invoke({ name: 'deck.pptx' });
        expect(first).toContain('слайд 2');
        expect(first).toContain('диаграмма перекрывает таблицу');

        s.review.issues = [];
        await s.presentationTools.pptx_create.invoke({ name: 'deck.pptx', slides });
        const second = await s.presentationTools.file_verify.invoke({ name: 'deck.pptx' });
        expect(second).toContain('Проверка пройдена');

        const out = JSON.parse(
            await s.presentationTools.publish_file.invoke({ name: 'deck.pptx' }),
        ) as { name: string; mediaType: string };
        expect(out).toMatchObject({ name: 'deck.pptx', mediaType: PPTX_TYPE });
        expect(s.ctx.attachments.list().map((a) => a.name)).toEqual(['deck.pptx']);
        const zip = await JSZip.loadAsync(s.userFiles.saved[0]?.buffer ?? Buffer.alloc(0));
        expect(Object.keys(zip.files)).toContain('ppt/slides/slide2.xml');
    });

    it('пересечение областей и переполнение текста — ошибки с номерами слайда и элемента', async () => {
        const s = buildE2e();
        const overlap = await s.presentationTools.pptx_create.invoke({
            name: 'bad.pptx',
            slides: [
                {
                    elements: [
                        {
                            kind: 'heading',
                            text: 'А',
                            area: { col: 1, row: 1, colSpan: 6, rowSpan: 2 },
                        },
                        {
                            kind: 'text',
                            paragraphs: ['Б'],
                            area: { col: 4, row: 2, colSpan: 6, rowSpan: 2 },
                        },
                    ],
                },
            ],
        });
        expect(overlap).toMatch(/слайд 1/);
        expect(overlap).toMatch(/элемент/);

        const overflow = await s.presentationTools.pptx_create.invoke({
            name: 'bad.pptx',
            slides: [
                slides[0],
                {
                    template: 'content',
                    elements: [
                        { kind: 'heading', text: 'Длинный текст' },
                        {
                            kind: 'text',
                            paragraphs: Array(10).fill(Array(150).fill('слово').join(' ')),
                        },
                    ],
                },
            ],
        });
        expect(overflow).toMatch(/слайд 2/);
        expect(overflow).toContain('не помещается');
        expect(s.userFiles.saved).toHaveLength(0);
    });

    it('вложение pptx: замена текста и дублирование слайда, проверка, публикация с оформлением', async () => {
        const maker = buildE2e();
        maker.rasterizer.setTexts(['a', 'b']);
        await maker.presentationTools.pptx_create.invoke({ name: 'src.pptx', slides });
        await maker.presentationTools.file_verify.invoke({ name: 'src.pptx' });
        await maker.presentationTools.publish_file.invoke({ name: 'src.pptx' });
        const source = maker.userFiles.saved[0]?.buffer ?? Buffer.alloc(0);

        const s = buildE2e();
        s.rasterizer.setTexts(['a', 'b', 'c']);
        s.userFiles.attach('att-1', 'deck.pptx', PPTX_TYPE, source);
        await s.presentationTools.import_file.invoke({ fileId: 'att-1' });

        const read = JSON.parse(
            await s.presentationTools.pptx_read.invoke({ name: 'deck.pptx' }),
        ) as {
            slides: unknown[];
        };
        expect(read.slides).toHaveLength(2);

        const edited = JSON.parse(
            await s.presentationTools.pptx_edit.invoke({
                name: 'deck.pptx',
                operations: [
                    { type: 'replace_text', find: 'Итоги квартала', replace: 'Итоги года' },
                    { type: 'duplicate_slide', slide: 2 },
                ],
            }),
        ) as { applied: number; replacements: number };
        expect(edited).toMatchObject({ applied: 2, replacements: 1 });

        expect(await s.presentationTools.publish_file.invoke({ name: 'deck.pptx' })).toContain(
            'Файл изменён и требует проверки',
        );
        expect(await s.presentationTools.file_verify.invoke({ name: 'deck.pptx' })).toContain(
            'Проверка пройдена',
        );
        await s.presentationTools.publish_file.invoke({ name: 'deck.pptx' });

        const before = await JSZip.loadAsync(source);
        const after = await JSZip.loadAsync(s.userFiles.saved[0]?.buffer ?? Buffer.alloc(0));
        const slide1 = (await after.file('ppt/slides/slide1.xml')?.async('string')) ?? '';
        expect(slide1).toContain('Итоги года');
        expect(slide1).toContain('Arial');
        expect(Object.keys(after.files)).toContain('ppt/slides/slide3.xml');
        // тема и мастера не тронуты
        expect(await after.file('ppt/theme/theme1.xml')?.async('string')).toBe(
            await before.file('ppt/theme/theme1.xml')?.async('string'),
        );
    });

    it('файл, собранный специалистом по файлам, доступен специалисту по презентациям и наоборот', async () => {
        const s = buildE2e();
        await s.filesTools.docx_create.invoke({
            name: 'brief.docx',
            blocks: [{ type: 'paragraph', runs: [{ text: 'Бриф' }] }],
        });
        const listed = await s.presentationTools.list_workspace.invoke({});
        expect(listed).toContain('brief.docx');
        expect(await s.presentationTools.docx_read.invoke({ name: 'brief.docx' })).toContain(
            'Бриф',
        );

        await s.presentationTools.pptx_create.invoke({ name: 'deck.pptx', slides });
        expect(await s.filesTools.pptx_read.invoke({ name: 'deck.pptx' })).toContain(
            'Итоги квартала',
        );
    });
});
