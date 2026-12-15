import { describe, expect, it } from 'vitest';
import { DocxEditOperation, type DocxEditOperationInput } from '../../domain/docx-edit-operation';
import { EditOperationError } from '../../domain/errors';
import type { ReadBlock } from '../../domain/doc-block';
import type { EditOutcome } from '../../domain/edit-outcome';
import { DocxWordDocument } from '../../infrastructure/docx-word-document';
import {
    HEADER_XML,
    NUMBERING_XML,
    STYLES_XML,
    buildContractDocx,
    buildLibraryDocx,
    partOf,
} from '../support/ooxml-fixtures';

const word = new DocxWordDocument();

async function edit(
    file: Buffer,
    inputs: readonly DocxEditOperationInput[],
): Promise<{ file: Buffer; outcome: EditOutcome }> {
    return word.edit({ file, operations: DocxEditOperation.all(inputs) });
}

async function readBlocks(file: Buffer): Promise<ReadBlock[]> {
    return (await word.read(file)).blocks;
}

const paragraphText = (blocks: ReadBlock[], paragraph: number): string | undefined => {
    for (const block of blocks) {
        if (block.type === 'paragraph' && block.paragraph === paragraph)
            return block.runs.map((r) => r.text).join('');
        if (block.type === 'heading' && block.paragraph === paragraph) return block.text;
        if (block.type === 'list') {
            const item = block.items.find((i) => i.paragraph === paragraph);
            if (item !== undefined) return item.text;
        }
    }
    return undefined;
};

const errorOf = async (promise: Promise<unknown>): Promise<string | undefined> => {
    const error = await promise.catch((e: unknown) => e);
    if (error instanceof EditOperationError) return error.message;
    return error instanceof Error ? `другая ошибка: ${error.message}` : undefined;
};

describe('DocxWordDocument.edit', () => {
    describe('set_paragraph_text', () => {
        it('writes the text into the first run keeping its rPr and the paragraph pPr', async () => {
            const source = await buildContractDocx();

            const { file, outcome } = await edit(source, [
                {
                    type: 'set_paragraph_text',
                    paragraph: 2,
                    text: 'Оплата в течение 10 рабочих дней',
                },
            ]);

            const xml = await partOf(file, 'word/document.xml');
            expect(paragraphText(await readBlocks(file), 2)).toBe(
                'Оплата в течение 10 рабочих дней',
            );
            // pPr (стиль, нумерация, выравнивание) и rPr первого фрагмента на месте, второй фрагмент удалён
            expect(xml).toContain('<w:pStyle w:val="ListParagraph"/>');
            expect(xml).toContain('<w:numId w:val="1"/>');
            expect(xml).toContain('<w:jc w:val="both"/>');
            expect(xml).toContain('<w:rFonts w:ascii="Arial" w:hAnsi="Arial"/><w:b/>');
            expect(xml).not.toContain('в течение 30 дней');
            expect(outcome.applied).toBe(1);
            expect(outcome.replacements).toBe(0);
            expect(outcome.warnings.join(' ')).toMatch(/абзац 2.*оформление начала абзаца/);
        });

        it('does not warn when the paragraph had uniform formatting', async () => {
            const source = await buildContractDocx();

            const { outcome } = await edit(source, [
                { type: 'set_paragraph_text', paragraph: 1, text: 'Новый заголовок' },
            ]);

            expect(outcome.warnings).toEqual([]);
        });

        it('keeps styles, numbering and the header untouched', async () => {
            const source = await buildContractDocx();

            const { file } = await edit(source, [
                { type: 'set_paragraph_text', paragraph: 3, text: 'Заказчик: АО «Бета»' },
            ]);

            expect(await partOf(file, 'word/styles.xml')).toBe(STYLES_XML);
            expect(await partOf(file, 'word/numbering.xml')).toBe(NUMBERING_XML);
            expect(await partOf(file, 'word/header1.xml')).toBe(HEADER_XML);
            const xml = await partOf(file, 'word/document.xml');
            expect(xml).toContain('<w:headerReference w:type="default" r:id="rId2"/>');
            expect(xml).toContain('w:pgSz');
        });

        it('writes text as data and turns line breaks and tabs into Word elements', async () => {
            const source = await buildContractDocx();
            const text = '<w:b>&</w:b> =1+1\nвторая строка\tтаб';

            const { file } = await edit(source, [
                { type: 'set_paragraph_text', paragraph: 3, text },
            ]);

            const xml = await partOf(file, 'word/document.xml');
            expect(xml).toContain('&lt;w:b&gt;&amp;&lt;/w:b&gt;');
            expect(xml).toContain('<w:br/>');
            expect(xml).toContain('<w:tab/>');
            expect(paragraphText(await readBlocks(file), 3)).toBe(text);
        });

        it('works on a docx built by the docx library and keeps its styles', async () => {
            const source = await buildLibraryDocx();

            const { file } = await edit(source, [
                { type: 'set_paragraph_text', paragraph: 1, text: 'Новый отчёт' },
                { type: 'set_paragraph_text', paragraph: 3, text: 'Первый пункт' },
            ]);

            const blocks = await readBlocks(file);
            expect(blocks[0]).toMatchObject({ type: 'heading', level: 1, text: 'Новый отчёт' });
            expect(blocks[2]).toMatchObject({ type: 'list', ordered: true });
            expect(paragraphText(blocks, 3)).toBe('Первый пункт');
            expect(await partOf(file, 'word/numbering.xml')).toBe(
                await partOf(source, 'word/numbering.xml'),
            );
            expect(await partOf(file, 'word/styles.xml')).toBe(
                await partOf(source, 'word/styles.xml'),
            );
        });
    });

    describe('set_table_cell', () => {
        it('replaces the cell text', async () => {
            const source = await buildContractDocx();

            const { file } = await edit(source, [
                { type: 'set_table_cell', table: 1, row: 2, column: 2, text: '250' },
            ]);

            const table = (await readBlocks(file)).find((b) => b.type === 'table' && b.table === 1);
            expect(table).toMatchObject({ header: ['Товар', 'Цена'], rows: [['Стул', '250']] });
        });

        it('addresses columns with gridSpan and rejects a column inside a merged cell', async () => {
            const source = await buildContractDocx();

            const { file } = await edit(source, [
                { type: 'set_table_cell', table: 2, row: 1, column: 3, text: 'Всего' },
            ]);
            const table = (await readBlocks(file)).find((b) => b.type === 'table' && b.table === 2);
            expect(table).toMatchObject({ header: ['Итого', 'Всего'] });

            expect(
                await errorOf(
                    edit(source, [
                        { type: 'set_table_cell', table: 2, row: 1, column: 2, text: 'x' },
                    ]),
                ),
            ).toMatch(/операция 1: столбец 2 внутри объединённой ячейки/);
        });

        it.each([
            [{ table: 3, row: 1, column: 1 }, /таблица 3 не найдена/],
            [{ table: 1, row: 9, column: 1 }, /строка 9 не найдена/],
            [{ table: 1, row: 1, column: 7 }, /столбец 7 не найден/],
        ])('reports a missing address %j', async (address, reason) => {
            const source = await buildContractDocx();

            expect(
                await errorOf(edit(source, [{ type: 'set_table_cell', ...address, text: 'x' }])),
            ).toMatch(reason);
        });
    });

    describe('replace_text', () => {
        it('replaces every occurrence in the document and counts them', async () => {
            const source = await buildContractDocx();

            const { file, outcome } = await edit(source, [
                { type: 'replace_text', find: 'ООО «Альфа»', replace: 'АО «Альфа»' },
            ]);

            const blocks = await readBlocks(file);
            expect(paragraphText(blocks, 5)).toBe('АО «Альфа» и АО «Альфа»');
            // фраза на границе фрагментов тоже найдена
            expect(paragraphText(blocks, 3)).toBe('Заказчик: АО «Альфа»');
            expect(outcome.replacements).toBe(3);
        });

        it('merges fragments crossing the match boundary into the first one', async () => {
            const source = await buildContractDocx();

            const { file, outcome } = await edit(source, [
                {
                    type: 'replace_text',
                    find: 'Аль' + 'фа»',
                    replace: 'Бета»',
                    scope: 'paragraph',
                    paragraph: 3,
                },
            ]);

            const xml = await partOf(file, 'word/document.xml');
            expect(paragraphText(await readBlocks(file), 3)).toBe('Заказчик: ООО «Бета»');
            // второй (полужирный) фрагмент влит в первый
            expect(xml).not.toContain(
                '<w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve">фа»</w:t></w:r>',
            );
            expect(outcome.replacements).toBe(1);
            expect(outcome.warnings.join(' ')).toMatch(/абзац 3/);
        });

        it('limits the replacement to one paragraph with scope=paragraph', async () => {
            const source = await buildContractDocx();

            const { file, outcome } = await edit(source, [
                {
                    type: 'replace_text',
                    find: 'ООО',
                    replace: 'АО',
                    scope: 'paragraph',
                    paragraph: 5,
                },
            ]);

            const blocks = await readBlocks(file);
            expect(paragraphText(blocks, 5)).toBe('АО «Альфа» и АО «Альфа»');
            expect(paragraphText(blocks, 3)).toBe('Заказчик: ООО «Альфа»');
            expect(outcome.replacements).toBe(2);
        });

        it('replaces inside table cells', async () => {
            const source = await buildContractDocx();

            const { file } = await edit(source, [
                { type: 'replace_text', find: 'Стул', replace: 'Кресло' },
            ]);

            const table = (await readBlocks(file)).find((b) => b.type === 'table' && b.table === 1);
            expect(table).toMatchObject({ rows: [['Кресло', '100']] });
        });

        it('skips paragraphs with fields and says so', async () => {
            const source = await buildContractDocx();

            const { file, outcome } = await edit(source, [
                { type: 'replace_text', find: 'ООО «Альфа»', replace: 'АО «Альфа»' },
            ]);

            expect(paragraphText(await readBlocks(file), 4)).toBe('ООО «Альфа» стр. 7');
            expect(outcome.replacements).toBe(3);
            expect(outcome.warnings.join(' ')).toMatch(/абзац 4: не заменено вхождений — 1/);
        });

        it('fails when the phrase exists only in paragraphs that cannot be edited', async () => {
            const source = await buildContractDocx();

            expect(
                await errorOf(
                    edit(source, [{ type: 'replace_text', find: 'стр. 7', replace: 'x' }]),
                ),
            ).toMatch(
                /операция 1: фраза «стр\. 7» найдена только в абзацах, которые нельзя править/,
            );
        });

        it('fails when the phrase is not found', async () => {
            const source = await buildContractDocx();

            expect(
                await errorOf(
                    edit(source, [{ type: 'replace_text', find: 'нет такого', replace: 'x' }]),
                ),
            ).toBe('операция 1: фраза «нет такого» не найдена');
        });
    });

    describe('delete_paragraph', () => {
        it('removes the paragraph and leaves numbering of the batch tied to the original ids', async () => {
            const source = await buildContractDocx();

            const { file } = await edit(source, [
                { type: 'delete_paragraph', paragraph: 2 },
                { type: 'set_paragraph_text', paragraph: 3, text: 'Заказчик: АО «Бета»' },
            ]);

            const blocks = await readBlocks(file);
            // после правки документ перечитывается с новой нумерацией: бывший абзац 3 стал вторым
            expect(paragraphText(blocks, 2)).toBe('Заказчик: АО «Бета»');
            expect(paragraphText(blocks, 1)).toBe('Договор поставки');
        });

        it('refuses to delete a paragraph that carries a section break', async () => {
            const source = await buildContractDocx();

            expect(
                await errorOf(edit(source, [{ type: 'delete_paragraph', paragraph: 6 }])),
            ).toMatch(/операция 1: абзац 6 содержит разрыв раздела/);
        });

        it('fails on an operation addressed to an already deleted paragraph', async () => {
            const source = await buildContractDocx();

            expect(
                await errorOf(
                    edit(source, [
                        { type: 'delete_paragraph', paragraph: 3 },
                        { type: 'set_paragraph_text', paragraph: 3, text: 'x' },
                    ]),
                ),
            ).toBe('операция 2: абзац 3 уже удалён в этой пачке');
        });
    });

    describe('insert_paragraph_after', () => {
        it('copies pPr and rPr of the sample so style and numbering carry over', async () => {
            const source = await buildContractDocx();

            const { file } = await edit(source, [
                { type: 'insert_paragraph_after', paragraph: 2, text: 'Новый пункт' },
            ]);

            const blocks = await readBlocks(file);
            const list = blocks.find((b) => b.type === 'list');
            expect(list).toMatchObject({
                ordered: true,
                items: [{ text: 'Оплата в течение 30 дней' }, { text: 'Новый пункт' }],
            });
            const xml = await partOf(file, 'word/document.xml');
            expect(xml.match(/<w:numId w:val="1"\/>/g)).toHaveLength(2);
            expect(xml.match(/<w:rFonts w:ascii="Arial" w:hAnsi="Arial"\/><w:b\/>/g)).toHaveLength(
                2,
            );
        });

        it('keeps the order of several insertions after the same paragraph', async () => {
            const source = await buildContractDocx();

            const { file } = await edit(source, [
                { type: 'insert_paragraph_after', paragraph: 1, text: 'первый' },
                { type: 'insert_paragraph_after', paragraph: 1, text: 'второй' },
            ]);

            const blocks = await readBlocks(file);
            expect([2, 3].map((n) => paragraphText(blocks, n))).toEqual(['первый', 'второй']);
        });

        it('does not duplicate a section break of the sample', async () => {
            const source = await buildContractDocx();

            const { file } = await edit(source, [
                { type: 'insert_paragraph_after', paragraph: 6, text: 'после раздела' },
            ]);

            const xml = await partOf(file, 'word/document.xml');
            expect(xml.match(/<w:sectPr>/g)).toHaveLength(2);
        });
    });

    describe('atomicity and errors', () => {
        it('names the operation number when the paragraph does not exist', async () => {
            const source = await buildContractDocx();

            expect(
                await errorOf(
                    edit(source, [
                        { type: 'set_paragraph_text', paragraph: 1, text: 'ok' },
                        { type: 'set_paragraph_text', paragraph: 99, text: 'x' },
                        { type: 'delete_paragraph', paragraph: 2 },
                    ]),
                ),
            ).toBe('операция 2: абзац 99 не найден');
        });

        it('does not touch the source buffer when a later operation fails', async () => {
            const source = await buildContractDocx();
            const snapshot = Buffer.from(source);

            await edit(source, [
                { type: 'set_paragraph_text', paragraph: 1, text: 'ok' },
                { type: 'delete_paragraph', paragraph: 99 },
            ]).catch(() => undefined);

            expect(source.equals(snapshot)).toBe(true);
        });

        it.each<[string, DocxEditOperationInput]>([
            ['set_paragraph_text', { type: 'set_paragraph_text', paragraph: 4, text: 'x' }],
            ['delete_paragraph', { type: 'delete_paragraph', paragraph: 4 }],
            ['insert_paragraph_after', { type: 'insert_paragraph_after', paragraph: 4, text: 'x' }],
        ])('rejects %s on a paragraph with a field (editable: false)', async (_name, operation) => {
            const source = await buildContractDocx();

            expect(await errorOf(edit(source, [operation]))).toMatch(
                /операция 1: абзац 4 нельзя править \(поля, ревизии или элемент управления\)/,
            );
        });
    });
});
