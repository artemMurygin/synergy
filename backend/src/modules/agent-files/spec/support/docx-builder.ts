/* eslint-disable @typescript-eslint/no-deprecated -- bold/italics в TextRun штатные, предупреждение ложное */
import {
    Document,
    HeadingLevel,
    LevelFormat,
    Packer,
    Paragraph,
    Table,
    TableCell,
    TableRow,
    TextRun,
    WidthType,
    type FileChild,
} from 'docx';

/** Блок тестового docx: сборка фикстур; в production создание docx удалено. */
export type DocBlockInput =
    | { type: 'heading'; level: 1 | 2 | 3; text: string }
    | { type: 'paragraph'; runs: readonly { text: string; bold?: boolean; italic?: boolean }[] }
    | { type: 'list'; ordered?: boolean; items: readonly string[] }
    | { type: 'table'; header: readonly string[]; rows: readonly (readonly string[])[] };

const HEADINGS = {
    1: HeadingLevel.HEADING_1,
    2: HeadingLevel.HEADING_2,
    3: HeadingLevel.HEADING_3,
} as const;
const BULLET_REF = 'bullet-list';
const ORDERED_REF = 'ordered-list';

function buildTable(header: readonly string[], rows: readonly (readonly string[])[]): Table {
    const cell = (text: string, bold: boolean): TableCell =>
        new TableCell({
            children: [
                new Paragraph({ children: [new TextRun({ text, bold: bold || undefined })] }),
            ],
        });
    return new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: [
            new TableRow({
                tableHeader: true,
                children: header.map((text) => cell(text, true)),
            }),
            ...rows.map((row) => new TableRow({ children: row.map((text) => cell(text, false)) })),
        ],
    });
}

/** Собирает docx из блоков библиотекой `docx` (только для фикстур тестов). */
export function buildDocx(blocks: readonly DocBlockInput[]): Promise<Buffer> {
    let orderedInstance = 0;
    const children: FileChild[] = [];
    for (const block of blocks) {
        switch (block.type) {
            case 'heading':
                children.push(
                    new Paragraph({
                        heading: HEADINGS[block.level],
                        children: [new TextRun({ text: block.text })],
                    }),
                );
                break;
            case 'paragraph':
                children.push(
                    new Paragraph({
                        children: block.runs.map(
                            (run) =>
                                new TextRun({
                                    text: run.text,
                                    bold: run.bold === true ? true : undefined,
                                    italics: run.italic === true ? true : undefined,
                                }),
                        ),
                    }),
                );
                break;
            case 'list': {
                const ordered = block.ordered === true;
                const instance = ordered ? ++orderedInstance : 0;
                for (const item of block.items) {
                    children.push(
                        new Paragraph({
                            numbering: {
                                reference: ordered ? ORDERED_REF : BULLET_REF,
                                level: 0,
                                instance,
                            },
                            children: [new TextRun({ text: item })],
                        }),
                    );
                }
                break;
            }
            case 'table':
                children.push(buildTable(block.header, block.rows));
                break;
        }
    }
    const document = new Document({
        numbering: {
            config: [
                {
                    reference: BULLET_REF,
                    levels: [
                        { level: 0, format: LevelFormat.BULLET, text: '•', alignment: 'left' },
                    ],
                },
                {
                    reference: ORDERED_REF,
                    levels: [
                        { level: 0, format: LevelFormat.DECIMAL, text: '%1.', alignment: 'left' },
                    ],
                },
            ],
        },
        sections: [{ children }],
    });
    return Packer.toBuffer(document);
}
