import { Workbook } from 'exceljs';
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { assembleBook, type SheetMeta } from './book-loader';

async function xlsx(): Promise<Buffer> {
    const workbook = new Workbook();
    const price = workbook.addWorksheet('БАКСПЦ');
    price.getCell('D20').value = 'Педагогика';
    price.getCell('I20').value = 'Вожатый';
    price.getCell('AA20').value = 'МБ ВО';
    workbook.addWorksheet('МБ ПО ');
    workbook.addWorksheet('МБ ПО');
    workbook.addWorksheet('МБ БАК');
    // ссылки — как в экспорте Google: атрибут `location` у <hyperlink>
    const zip = await JSZip.loadAsync(await workbook.xlsx.writeBuffer());
    const path = 'xl/worksheets/sheet1.xml';
    const xml = (await zip.file(path)?.async('string')) ?? '';
    const links =
        '<hyperlinks><hyperlink ref="I20" location="&apos;МБ ПО &apos;!3:3"/>' +
        '<hyperlink display="МБ ВО" ref="AA20" location="&apos;МБ БАК&apos;!5:5"/></hyperlinks>';
    zip.file(path, xml.replace(/(<pageMargins|<\/worksheet>)/, `${links}$1`));
    return zip.generateAsync({ type: 'nodebuffer' });
}

const meta: SheetMeta[] = [
    { title: 'БАК/СПЦ', sheetId: 1, hidden: false },
    { title: 'МБ ПО ', sheetId: 2, hidden: false },
    { title: 'МБ ПО', sheetId: 3, hidden: false },
    { title: 'МБ БАК', sheetId: 4, hidden: true },
];

describe('assembleBook', () => {
    it('называет листы как в Google и берёт скрытость из метаданных', async () => {
        const { book } = await assembleBook('ЦП', await xlsx(), meta);
        expect(book.sheets.map((s) => [s.name, s.hidden])).toEqual([
            ['БАК/СПЦ', false],
            ['МБ ПО ', false],
            ['МБ ПО', false],
            ['МБ БАК', true],
        ]);
    });

    it('не обрезает имя цели ссылки: «МБ ПО » остаётся с пробелом', async () => {
        const { links } = await assembleBook('ЦП', await xlsx(), meta);
        expect(links).toEqual(
            expect.arrayContaining([
                { sheet: 'БАК/СПЦ', column: 'I', row: 20, targetSheet: 'МБ ПО ', targetRow: 3 },
                { sheet: 'БАК/СПЦ', column: 'AA', row: 20, targetSheet: 'МБ БАК', targetRow: 5 },
            ]),
        );
    });
});

describe('assembleBook: гиперссылки ячеек', () => {
    it('внутренние ссылки получают URL Google с gid листа', async () => {
        const { hyperlinks } = await assembleBook('ЦП', await xlsx(), meta, 'BOOK');
        expect(hyperlinks).toEqual(
            expect.arrayContaining([
                { sheet: 'БАК/СПЦ', cell: 'AA20', location: "'МБ БАК'!5:5", url: 'https://docs.google.com/spreadsheets/d/BOOK/edit#gid=4&range=5:5' },
            ]),
        );
    });

    it('внешние ссылки берутся из связей листа', async () => {
        const workbook = new Workbook();
        workbook.addWorksheet('СПО').getCell('W29').value = { text: 'УП', hyperlink: 'https://drive.google.com/x' };
        const data = Buffer.from(await workbook.xlsx.writeBuffer());
        const { hyperlinks } = await assembleBook('ЦП', data, [{ title: 'СПО', sheetId: 9, hidden: false }], 'BOOK');
        expect(hyperlinks).toEqual([{ sheet: 'СПО', cell: 'W29', url: 'https://drive.google.com/x' }]);
    });
});
