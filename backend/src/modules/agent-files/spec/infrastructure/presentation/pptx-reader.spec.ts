import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { WorkspaceError, WorkspaceErrorCode } from '../../../domain/errors';
import type { PresentationText } from '../../../domain/presentation/presentation-text';
import { Presentation } from '../../../infrastructure/presentation/presentation';
import { buildFixture, partText, placed } from './pptx-fixture';

const read = (file: Buffer, fromSlide = 1, maxChars = 100_000): Promise<PresentationText> =>
    new Presentation().read({ file, fromSlide, maxChars });

const codeOf = async (promise: Promise<unknown>): Promise<string> => {
    try {
        await promise;
    } catch (error) {
        if (error instanceof WorkspaceError) return `${error.code}: ${error.message}`;
        throw error;
    }
    throw new Error('ошибки не было');
};

describe('Presentation.read', () => {
    it('читает слайды по порядку: фигуры с id и абзацами, таблицы, заметки', async () => {
        const file = await buildFixture([
            {
                elements: [
                    placed({ kind: 'heading', text: 'Итоги года' }, 32),
                    placed({ kind: 'text', paragraphs: ['Первый абзац', 'Второй абзац'] }),
                    placed({
                        kind: 'table',
                        header: ['Имя', 'Цена'],
                        rows: [['Болт', '10']],
                    }),
                ],
                notes: 'Рассказать про выручку',
            },
            { elements: [placed({ kind: 'heading', text: 'Второй слайд' }, 32)] },
        ]);
        const text = await read(file);
        expect(text.totalSlides).toBe(2);
        expect(text.slides.map((s) => s.number)).toEqual([1, 2]);
        const first = text.slides[0];
        const heading = first.shapes.find((s) => s.paragraphs.includes('Итоги года'));
        expect(heading).toMatchObject({ editable: true, paragraphs: ['Итоги года'] });
        expect(typeof heading?.id).toBe('number');
        const body = first.shapes.find((s) => s.paragraphs.includes('Первый абзац'));
        expect(body?.paragraphs).toEqual(['Первый абзац', 'Второй абзац']);
        expect(first.tables).toHaveLength(1);
        expect(first.tables[0].rows).toEqual([
            ['Имя', 'Цена'],
            ['Болт', '10'],
        ]);
        expect(first.notes).toEqual(['Рассказать про выручку']);
        expect(text.slides[1].shapes[0].paragraphs).toEqual(['Второй слайд']);
        expect(text.nextSlide).toBeUndefined();
        const ids = [...first.shapes.map((s) => s.id), ...first.tables.map((t) => t.id)];
        expect(new Set(ids).size).toBe(ids.length);
    });

    it('порядок слайдов берётся из p:sldIdLst, а не из имён файлов', async () => {
        const file = await buildFixture([
            { elements: [placed({ kind: 'heading', text: 'А' }, 32)] },
            { elements: [placed({ kind: 'heading', text: 'Б' }, 32)] },
        ]);
        const zip = await JSZip.loadAsync(file);
        const xml = await partText(zip, 'ppt/presentation.xml');
        const entries = xml.match(/<p:sldId [^>]*\/>/g) ?? [];
        expect(entries).toHaveLength(2);
        zip.file(
            'ppt/presentation.xml',
            xml.replace(entries.slice(0, 2).join(''), entries.slice(0, 2).reverse().join('')),
        );
        const text = await read(await zip.generateAsync({ type: 'nodebuffer' }));
        expect(text.slides.map((s) => s.shapes[0].paragraphs[0])).toEqual(['Б', 'А']);
    });

    it('лимит объёма: слайд целиком, продолжение с nextSlide', async () => {
        const file = await buildFixture([
            { elements: [placed({ kind: 'text', paragraphs: ['а'.repeat(60)] })] },
            { elements: [placed({ kind: 'text', paragraphs: ['б'.repeat(60)] })] },
        ]);
        const first = await read(file, 1, 80);
        expect(first.slides.map((s) => s.number)).toEqual([1]);
        expect(first.nextSlide).toBe(2);
        const second = await read(file, 2, 80);
        expect(second.slides.map((s) => s.number)).toEqual([2]);
        expect(second.nextSlide).toBeUndefined();
    });

    it('изображения пропускаются с подсчётом, SmartArt и поля не правятся', async () => {
        const file = await buildFixture([
            { elements: [placed({ kind: 'heading', text: 'Т' }, 32)] },
        ]);
        const zip = await JSZip.loadAsync(file);
        const path = 'ppt/slides/slide1.xml';
        const xml = await partText(zip, path);
        const extra =
            '<p:pic><p:nvPicPr><p:cNvPr id="90" name="Pic"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill/><p:spPr/></p:pic>' +
            '<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="91" name="Smart"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr><p:xfrm/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/diagram"/></a:graphic></p:graphicFrame>' +
            '<p:sp><p:nvSpPr><p:cNvPr id="92" name="Num"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:p><a:fld id="{1}" type="slidenum"><a:t>7</a:t></a:fld></a:p></p:txBody></p:sp>';
        zip.file(path, xml.replace('</p:spTree>', `${extra}</p:spTree>`));
        const text = await read(await zip.generateAsync({ type: 'nodebuffer' }));
        const slide = text.slides[0];
        expect(slide.skippedImages).toBe(1);
        expect(text.skippedImages).toBe(1);
        expect(slide.shapes.find((s) => s.id === 91)).toMatchObject({
            kind: 'smartart',
            editable: false,
        });
        expect(slide.shapes.find((s) => s.id === 92)).toMatchObject({
            editable: false,
            paragraphs: ['7'],
        });
    });

    it('повреждённый архив — «файл повреждён»', async () => {
        const message = await codeOf(read(Buffer.alloc(200, 7)));
        expect(message).toContain(WorkspaceErrorCode.Corrupted);
        expect(message).toContain('Файл повреждён');
    });

    it('битый XML слайда — «файл повреждён»', async () => {
        const file = await buildFixture([
            { elements: [placed({ kind: 'heading', text: 'Т' }, 32)] },
        ]);
        const zip = await JSZip.loadAsync(file);
        zip.file('ppt/slides/slide1.xml', '<p:sld><<<');
        const message = await codeOf(read(await zip.generateAsync({ type: 'nodebuffer' })));
        expect(message).toContain('Файл повреждён');
    });

    it('зашифрованный файл (OLE) — «файл защищён паролем»', async () => {
        const ole = Buffer.concat([
            Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]),
            Buffer.alloc(100),
        ]);
        const message = await codeOf(read(ole));
        expect(message).toContain(WorkspaceErrorCode.PasswordProtected);
        expect(message).toContain('защищён паролем');
    });

    it('архив не pptx — «ожидался pptx»', async () => {
        const zip = new JSZip();
        zip.file('word/document.xml', '<w:document/>');
        const message = await codeOf(read(await zip.generateAsync({ type: 'nodebuffer' })));
        expect(message).toContain(WorkspaceErrorCode.NotPptx);
        expect(message).toContain('Ожидался pptx');
    });
});
