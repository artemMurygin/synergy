import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { DocumentIssue } from '../../domain/verification/document-issue';
import { buildE2e, DOCX_TYPE, PPTX_TYPE } from '../support/e2e-harness';
import { buildDocx } from '../support/docx-builder';
import { buildFixture, placed } from '../infrastructure/presentation/pptx-fixture';

/** Презентация-вложение из двух слайдов (создание pptx агентом удалено). */
const deck = (): Promise<Buffer> =>
    buildFixture([
        {
            elements: [
                placed({ kind: 'heading', text: 'Итоги квартала' }, 32),
                placed({ kind: 'text', paragraphs: ['Отдел продаж'] }),
            ],
        },
        {
            elements: [
                placed({ kind: 'heading', text: 'Динамика продаж' }, 32),
                placed({
                    kind: 'table',
                    header: ['Месяц', 'Сумма'],
                    rows: [
                        ['Янв', '10'],
                        ['Фев', '14'],
                    ],
                }),
            ],
            notes: 'Показать динамику',
        },
    ]);

const slideIssue = DocumentIssue.of({
    source: 'visual',
    kind: 'overlap',
    page: 2,
    location: null,
    description: 'диаграмма перекрывает таблицу',
});

describe('специалист по презентациям: сквозные сценарии', () => {
    it('вложение pptx: замена текста и дублирование слайда, замечание по слайду 2, принятие и публикация с оформлением', async () => {
        const source = await deck();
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

        s.review.issues = [slideIssue];
        const first = await s.presentationTools.file_verify.invoke({ name: 'deck.pptx' });
        expect(first).toContain('слайд 2');
        expect(first).toContain('диаграмма перекрывает таблицу');

        s.review.issues = [];
        await s.presentationTools.pptx_edit.invoke({
            name: 'deck.pptx',
            operations: [{ type: 'replace_text', find: 'Отдел продаж', replace: 'Продажи' }],
        });
        expect(await s.presentationTools.file_verify.invoke({ name: 'deck.pptx' })).toContain(
            'Проверка пройдена',
        );

        const out = JSON.parse(
            await s.presentationTools.publish_file.invoke({ name: 'deck.pptx' }),
        ) as { name: string; mediaType: string };
        expect(out).toMatchObject({ name: 'deck.pptx', mediaType: PPTX_TYPE });
        expect(s.ctx.attachments.list().map((a) => a.name)).toEqual(['deck.pptx']);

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

    it('рабочая папка общая: файл специалиста по файлам виден специалисту по презентациям и наоборот', async () => {
        const s = buildE2e();
        s.userFiles.attach(
            'att-1',
            'brief.docx',
            DOCX_TYPE,
            await buildDocx([{ type: 'paragraph', runs: [{ text: 'Бриф' }] }]),
        );
        s.userFiles.attach('att-2', 'deck.pptx', PPTX_TYPE, await deck());

        await s.filesTools.import_file.invoke({ fileId: 'att-1' });
        const listed = await s.presentationTools.list_workspace.invoke({});
        expect(listed).toContain('brief.docx');
        expect(await s.presentationTools.docx_read.invoke({ name: 'brief.docx' })).toContain(
            'Бриф',
        );

        await s.presentationTools.import_file.invoke({ fileId: 'att-2' });
        expect(await s.filesTools.pptx_read.invoke({ name: 'deck.pptx' })).toContain(
            'Итоги квартала',
        );
    });
});
