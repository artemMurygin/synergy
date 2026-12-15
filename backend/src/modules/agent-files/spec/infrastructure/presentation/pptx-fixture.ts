import JSZip from 'jszip';
import PptxGenJS from 'pptxgenjs';

/** Элемент фикстуры слайда: только то, что нужно тестам чтения и правки pptx. */
export type FixtureElement =
    | { kind: 'heading'; text: string }
    | { kind: 'text'; paragraphs: string[] }
    | { kind: 'table'; header: string[]; rows: string[][] };

export interface PlacedElement {
    element: FixtureElement;
    fontSizePt: number;
}

export const placed = (element: FixtureElement, fontSizePt = 18): PlacedElement => ({
    element,
    fontSizePt,
});

const FRAME = { x: 0.5, y: 0.5, w: 6, h: 2 };
const FONT = 'Arial';
const TEXT_COLOR = '222222';

function addElement(slide: PptxGenJS.Slide, { element, fontSizePt }: PlacedElement): void {
    const base = { ...FRAME, fontFace: FONT, fontSize: fontSizePt, color: TEXT_COLOR, margin: 0 };
    switch (element.kind) {
        case 'heading':
            slide.addText(element.text, { ...base, bold: true, valign: 'middle' });
            return;
        case 'text':
            slide.addText(
                element.paragraphs.map((text) => ({ text, options: { breakLine: true } })),
                { ...base, valign: 'top', paraSpaceAfter: 6 },
            );
            return;
        case 'table': {
            const cell = (text: string, header: boolean): PptxGenJS.TableCell => ({
                text,
                options: header ? { bold: true, color: 'FFFFFF', fill: { color: 'C0392B' } } : {},
            });
            slide.addTable(
                [
                    element.header.map((h) => cell(h, true)),
                    ...element.rows.map((row) => row.map((c) => cell(c, false))),
                ],
                {
                    x: FRAME.x,
                    y: FRAME.y,
                    w: FRAME.w,
                    colW: element.header.map(() => FRAME.w / element.header.length),
                    fontFace: FONT,
                    fontSize: fontSizePt,
                    border: { type: 'solid', pt: 0.5, color: 'BFBFBF' },
                    valign: 'middle',
                },
            );
            return;
        }
    }
}

/**
 * pptxgenjs ставит всем фигурам слайда один и тот же `id`; для правки по `id` нужны уникальные
 * в пределах слайда: нумеруем `p:cNvPr` подряд с 1.
 */
async function uniqueShapeIds(file: Buffer): Promise<Buffer> {
    const zip = await JSZip.loadAsync(file);
    const slides = Object.keys(zip.files).filter((name) =>
        /^ppt\/slides\/slide\d+\.xml$/.test(name),
    );
    for (const name of slides) {
        const xml = await zip.file(name)?.async('string');
        if (xml === undefined) continue;
        let next = 0;
        zip.file(
            name,
            xml.replace(/<p:cNvPr id="\d+"/g, () => {
                next += 1;
                return `<p:cNvPr id="${String(next)}"`;
            }),
        );
    }
    return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

/** Собирает pptx 16:9 для тестов: слайд — список элементов и необязательные заметки. */
export async function buildFixture(
    slides: { elements: PlacedElement[]; notes?: string }[],
): Promise<Buffer> {
    const pptx = new PptxGenJS();
    pptx.defineLayout({ name: 'WIDE_16_9', width: 13.333, height: 7.5 });
    pptx.layout = 'WIDE_16_9';
    for (const planned of slides) {
        const slide = pptx.addSlide();
        slide.background = { color: 'FFFFFF' };
        for (const element of planned.elements) addElement(slide, element);
        if (planned.notes !== undefined) slide.addNotes(planned.notes);
    }
    const output = await pptx.write({ outputType: 'nodebuffer' });
    if (!Buffer.isBuffer(output)) throw new Error('pptxgenjs вернул не Buffer');
    return uniqueShapeIds(output);
}

/** Текст части архива; нет части — ошибка теста. */
export async function partText(zip: JSZip, path: string): Promise<string> {
    const file = zip.file(path);
    if (file === null) throw new Error(`в архиве нет части ${path}`);
    return file.async('string');
}
