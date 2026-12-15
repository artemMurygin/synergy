import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import type { EditOutcome } from '../../../domain/edit-outcome';
import type { PresentationText } from '../../../domain/presentation/presentation-text';
import { EditOperationError } from '../../../domain/errors';
import {
    PptxEditOperation,
    type PptxEditOperationInput,
} from '../../../domain/presentation/pptx-edit-operation';
import { Presentation } from '../../../infrastructure/presentation/presentation';
import { buildFixture, partText, placed } from './pptx-fixture';

const adapter = new Presentation();
const edit = (
    file: Buffer,
    inputs: PptxEditOperationInput[],
): Promise<{ file: Buffer; outcome: EditOutcome }> =>
    adapter.edit({ file, operations: PptxEditOperation.all(inputs) });
const read = (file: Buffer): Promise<PresentationText> =>
    adapter.read({ file, fromSlide: 1, maxChars: 100_000 });

const texts = async (file: Buffer): Promise<string[][]> =>
    (await read(file)).slides.map((s) => s.shapes.flatMap((shape) => [...shape.paragraphs]));

async function twoSlides(): Promise<Buffer> {
    return buildFixture([
        {
            elements: [
                placed({ kind: 'heading', text: 'Итоги 2025' }, 32),
                placed({ kind: 'text', paragraphs: ['Выручка 100', 'Прибыль 20'] }, 18),
                placed({ kind: 'table', header: ['Имя', 'Цена'], rows: [['Болт', '10']] }, 12),
            ],
            notes: 'Заметка',
        },
        { elements: [placed({ kind: 'heading', text: 'План' }, 32)] },
    ]);
}

const shapeIdOf = async (file: Buffer, slide: number, text: string): Promise<number> => {
    const found = (await read(file)).slides[slide - 1].shapes.find((s) =>
        s.paragraphs.some((p) => p.includes(text)),
    );
    if (found === undefined) throw new Error(`нет фигуры «${text}»`);
    return found.id;
};

const slideXml = async (file: Buffer, n: number): Promise<string> =>
    partText(await JSZip.loadAsync(file), `ppt/slides/slide${String(n)}.xml`);

describe('Presentation.edit: текст', () => {
    it('set_shape_text: меняет абзацы, сохраняет bodyPr, pPr и rPr первого фрагмента', async () => {
        const file = await twoSlides();
        const id = await shapeIdOf(file, 1, 'Выручка');
        const before = await slideXml(file, 1);
        const { file: after, outcome } = await edit(file, [
            { type: 'set_shape_text', slide: 1, shape: id, paragraphs: ['Новая выручка', 'Три'] },
        ]);
        expect(outcome.applied).toBe(1);
        expect((await texts(after))[0]).toContain('Новая выручка');
        expect((await texts(after))[0]).toContain('Три');
        expect((await texts(after))[0]).not.toContain('Выручка 100');
        const xml = await slideXml(after, 1);
        // Оформление исходного первого фрагмента перенесено на новые.
        expect(before).toContain('sz="1800"');
        expect(xml.match(/sz="1800"/g)?.length).toBeGreaterThanOrEqual(2);
        expect(xml).toContain('typeface="Arial"');
        // Остальные слайды и фигуры не тронуты.
        expect(await slideXml(after, 2)).toBe(await slideXml(file, 2));
        expect(xml).toContain('Итоги 2025');
    });

    it('set_shape_text: bodyPr остаётся тем же', async () => {
        const file = await twoSlides();
        const id = await shapeIdOf(file, 1, 'Выручка');
        const bodyPr = (xml: string): string[] =>
            (xml.match(/<a:bodyPr([^>]*?)\/?>/g) ?? []).map((tag) => tag.replace(/\/?>$/, ''));
        const before = bodyPr(await slideXml(file, 1));
        const { file: after } = await edit(file, [
            { type: 'set_shape_text', slide: 1, shape: id, paragraphs: ['X'] },
        ]);
        expect(bodyPr(await slideXml(after, 1))).toEqual(before);
    });

    it('set_table_cell: меняет ячейку с сохранением оформления', async () => {
        const file = await twoSlides();
        const table = (await read(file)).slides[0].tables[0];
        const { file: after } = await edit(file, [
            { type: 'set_table_cell', slide: 1, table: table.id, row: 2, column: 2, text: '99' },
        ]);
        const updated = (await read(after)).slides[0].tables[0];
        expect(updated.rows).toEqual([
            ['Имя', 'Цена'],
            ['Болт', '99'],
        ]);
        expect(await slideXml(after, 1)).toContain('sz="1200"');
    });

    it('replace_text: по всей презентации и на заданном слайде', async () => {
        const file = await buildFixture([
            { elements: [placed({ kind: 'text', paragraphs: ['Отдел А и отдел А'] })] },
            { elements: [placed({ kind: 'text', paragraphs: ['Отдел А'] })] },
        ]);
        const all = await edit(file, [
            { type: 'replace_text', find: 'Отдел А', replace: 'Отдел Б' },
        ]);
        expect(all.outcome.replacements).toBe(2);
        expect(await texts(all.file)).toEqual([['Отдел Б и отдел А'], ['Отдел Б']]);
        const one = await edit(file, [
            { type: 'replace_text', find: 'Отдел А', replace: 'Х', slide: 2 },
        ]);
        expect(await texts(one.file)).toEqual([['Отдел А и отдел А'], ['Х']]);
    });

    it('replace_text: фраза через границы фрагментов сливает их в первый', async () => {
        const file = await buildFixture([
            { elements: [placed({ kind: 'text', paragraphs: ['Привет мир'] })] },
        ]);
        const zip = await JSZip.loadAsync(file);
        const xml = await partText(zip, 'ppt/slides/slide1.xml');
        const split = xml.replace(
            /<a:r>(<a:rPr[^>]*\/>|<a:rPr[^>]*>.*?<\/a:rPr>)?<a:t>Привет мир<\/a:t><\/a:r>/,
            (_m, rPr: string | undefined) =>
                `<a:r>${rPr ?? ''}<a:t>При</a:t></a:r><a:r>${rPr ?? ''}<a:t>вет мир</a:t></a:r>`,
        );
        expect(split).not.toBe(xml);
        zip.file('ppt/slides/slide1.xml', split);
        const prepared = await zip.generateAsync({ type: 'nodebuffer' });
        const { file: after, outcome } = await edit(prepared, [
            { type: 'replace_text', find: 'ивет', replace: 'ОК' },
        ]);
        expect(outcome.replacements).toBe(1);
        expect(await texts(after)).toEqual([['ПрОК мир']]);
        expect(await slideXml(after, 1)).toContain('<a:t>ПрОК мир</a:t>');
    });

    it('неприменимая операция: ошибка с номером операции, исходный буфер не меняется', async () => {
        const file = await twoSlides();
        const copy = Buffer.from(file);
        const id = await shapeIdOf(file, 1, 'Выручка');
        const attempt = edit(file, [
            { type: 'set_shape_text', slide: 1, shape: id, paragraphs: ['X'] },
            { type: 'set_shape_text', slide: 1, shape: 9999, paragraphs: ['Y'] },
        ]);
        await expect(attempt).rejects.toBeInstanceOf(EditOperationError);
        await expect(attempt).rejects.toThrow(/^операция 2: фигура 9999 на слайде 1 не найдена/);
        expect(file.equals(copy)).toBe(true);
    });

    it('фраза не найдена и слайд вне диапазона — понятные причины', async () => {
        const file = await twoSlides();
        await expect(
            edit(file, [{ type: 'replace_text', find: 'нет такого', replace: 'x' }]),
        ).rejects.toThrow('операция 1: фраза «нет такого» не найдена');
        await expect(edit(file, [{ type: 'delete_slide', slide: 5 }])).rejects.toThrow(
            /операция 1: слайд 5 не найден/,
        );
    });

    it('фигуру с полем править нельзя', async () => {
        const file = await buildFixture([
            { elements: [placed({ kind: 'heading', text: 'Т' }, 32)] },
        ]);
        const zip = await JSZip.loadAsync(file);
        const xml = await partText(zip, 'ppt/slides/slide1.xml');
        zip.file(
            'ppt/slides/slide1.xml',
            xml.replace(
                '</p:spTree>',
                '<p:sp><p:nvSpPr><p:cNvPr id="92" name="Num"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:p><a:fld id="{1}" type="slidenum"><a:t>7</a:t></a:fld></a:p></p:txBody></p:sp></p:spTree>',
            ),
        );
        const locked = await zip.generateAsync({ type: 'nodebuffer' });
        await expect(
            edit(locked, [{ type: 'set_shape_text', slide: 1, shape: 92, paragraphs: ['X'] }]),
        ).rejects.toThrow(/нельзя править/);
    });
});

describe('Presentation.edit: слайды', () => {
    const threeSlides = (): Promise<Buffer> =>
        buildFixture(
            ['Один', 'Два', 'Три'].map((title) => ({
                elements: [placed({ kind: 'heading', text: title }, 32)],
            })),
        );
    const titles = async (file: Buffer): Promise<string[]> => (await texts(file)).map((s) => s[0]);

    it('duplicate_slide: копия после исходного, оформление и разметка сохранены, заметки не копируются', async () => {
        const file = await twoSlides();
        const { file: after } = await edit(file, [{ type: 'duplicate_slide', slide: 1 }]);
        const result = await read(after);
        expect(result.slides).toHaveLength(3);
        expect(result.slides[1].shapes.map((s) => s.paragraphs)).toEqual(
            result.slides[0].shapes.map((s) => s.paragraphs),
        );
        expect(result.slides[0].notes).toEqual(['Заметка']);
        expect(result.slides[1].notes).toEqual([]);
        expect(result.slides[2].shapes[0].paragraphs).toEqual(['План']);

        const zip = await JSZip.loadAsync(after);
        const original = await partText(zip, 'ppt/slides/slide1.xml');
        const copyName =
            Object.keys(zip.files).find(
                (name) =>
                    /^ppt\/slides\/slide\d+\.xml$/.test(name) &&
                    !['ppt/slides/slide1.xml', 'ppt/slides/slide2.xml'].includes(name),
            ) ?? '';
        expect(copyName).not.toBe('');
        const copy = await partText(zip, copyName);
        expect(copy.match(/<a:rPr[^>]*>/g)).toEqual(original.match(/<a:rPr[^>]*>/g));
        const copyRels = await partText(
            zip,
            `${copyName.replace('slides/', 'slides/_rels/')}.rels`,
        );
        expect(copyRels).not.toContain('notesSlide');
        expect(copyRels).toContain('slideLayout');
        const types = await partText(zip, '[Content_Types].xml');
        expect(types).toContain(`/${copyName}`);
        const rels = await partText(zip, 'ppt/_rels/presentation.xml.rels');
        expect(rels).toContain(copyName.replace('ppt/', ''));
        const ids =
            (await partText(zip, 'ppt/presentation.xml')).match(/<p:sldId [^>]*id="(\d+)"/g) ?? [];
        expect(new Set(ids).size).toBe(3);
    });

    it('duplicate_slide с after: копия встаёт после указанного слайда; копию можно править', async () => {
        const file = await threeSlides();
        const { file: after } = await edit(file, [
            { type: 'duplicate_slide', slide: 1, after: 3 },
            { type: 'replace_text', find: 'Один', replace: 'Копия', slide: 4 },
        ]);
        expect(await titles(after)).toEqual(['Один', 'Два', 'Три', 'Копия']);
        const first = await edit(file, [{ type: 'duplicate_slide', slide: 3, after: 0 }]);
        expect(await titles(first.file)).toEqual(['Три', 'Один', 'Два', 'Три']);
    });

    it('delete_slide: слайд исчезает из списка, связей и архива', async () => {
        const file = await twoSlides();
        const { file: after } = await edit(file, [{ type: 'delete_slide', slide: 1 }]);
        expect(await titles(after)).toEqual(['План']);
        const zip = await JSZip.loadAsync(after);
        const names = Object.keys(zip.files);
        expect(names.filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))).toHaveLength(1);
        expect(names.filter((n) => /^ppt\/notesSlides\/notesSlide\d+\.xml$/.test(n))).toHaveLength(
            1,
        );
        const types = await partText(zip, '[Content_Types].xml');
        expect(types.match(/notesSlides\/notesSlide\d+\.xml/g)).toHaveLength(1);
        expect(types.match(/slides\/slide\d+\.xml/g)).toHaveLength(1);
        const rels = await partText(zip, 'ppt/_rels/presentation.xml.rels');
        expect(rels.match(/slides\/slide\d+\.xml/g)).toHaveLength(1);
    });

    it('последний слайд удалить нельзя', async () => {
        const file = await buildFixture([
            { elements: [placed({ kind: 'heading', text: 'Один' }, 32)] },
        ]);
        await expect(edit(file, [{ type: 'delete_slide', slide: 1 }])).rejects.toThrow(
            'операция 1: нельзя удалить последний слайд презентации',
        );
        const two = await twoSlides();
        await expect(
            edit(two, [
                { type: 'delete_slide', slide: 1 },
                { type: 'delete_slide', slide: 1 },
            ]),
        ).rejects.toThrow(/операция 2: нельзя удалить последний слайд/);
    });

    it('move_slide: переставляет слайд на позицию', async () => {
        const file = await threeSlides();
        const a = await edit(file, [{ type: 'move_slide', slide: 3, to: 1 }]);
        expect(await titles(a.file)).toEqual(['Три', 'Один', 'Два']);
        const b = await edit(file, [{ type: 'move_slide', slide: 1, to: 3 }]);
        expect(await titles(b.file)).toEqual(['Два', 'Три', 'Один']);
        await expect(edit(file, [{ type: 'move_slide', slide: 1, to: 9 }])).rejects.toThrow(
            /операция 1: позиция 9 вне презентации/,
        );
    });

    it('move_slide на первую позицию: записи разделов следуют порядку слайдов', async () => {
        const file = await threeSlides();
        const zip = await JSZip.loadAsync(file);
        const xml = await partText(zip, 'ppt/presentation.xml');
        const ids = [...xml.matchAll(/<p:sldId [^>]*\bid="(\d+)"/g)].map((m) => m[1]);
        const sections =
            '<p:extLst><p:ext uri="{521415D9-36F7-43E2-AB2F-B90AF26B5E84}">' +
            '<p14:sectionLst xmlns:p14="http://schemas.microsoft.com/office/powerpoint/2010/main">' +
            '<p14:section name="A" id="{00000000-0000-0000-0000-000000000001}"><p14:sldIdLst>' +
            `<p14:sldId id="${ids[0]}"/><p14:sldId id="${ids[1]}"/></p14:sldIdLst></p14:section>` +
            '<p14:section name="B" id="{00000000-0000-0000-0000-000000000002}"><p14:sldIdLst>' +
            `<p14:sldId id="${ids[2]}"/></p14:sldIdLst></p14:section>` +
            '</p14:sectionLst></p:ext></p:extLst>';
        zip.file(
            'ppt/presentation.xml',
            xml.replace('</p:presentation>', `${sections}</p:presentation>`),
        );
        const withSections = await zip.generateAsync({ type: 'nodebuffer' });

        const { file: after } = await edit(withSections, [{ type: 'move_slide', slide: 3, to: 1 }]);
        const result = await partText(await JSZip.loadAsync(after), 'ppt/presentation.xml');
        const order = [...result.matchAll(/<p:sldId [^>]*\bid="(\d+)"/g)].map((m) => m[1]);
        const sectionOrder = [...result.matchAll(/<p14:sldId id="(\d+)"/g)].map((m) => m[1]);
        expect(order).toEqual([ids[2], ids[0], ids[1]]);
        expect(sectionOrder).toEqual(order);
    });

    it('пачка слайдовых операций применяется последовательно', async () => {
        const file = await threeSlides();
        const { file: after, outcome } = await edit(file, [
            { type: 'delete_slide', slide: 2 },
            { type: 'duplicate_slide', slide: 2 },
            { type: 'move_slide', slide: 1, to: 3 },
        ]);
        expect(outcome.applied).toBe(3);
        expect(await titles(after)).toEqual(['Три', 'Три', 'Один']);
    });
});
