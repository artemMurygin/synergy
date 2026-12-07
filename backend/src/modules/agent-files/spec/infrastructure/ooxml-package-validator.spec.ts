import { Document, Packer, Paragraph } from 'docx';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { OoxmlPackageValidator } from '../../infrastructure/ooxml-package-validator';

async function xlsxWith(fill: (sheet: ExcelJS.Worksheet) => void, name = 'Лист'): Promise<Buffer> {
    const workbook = new ExcelJS.Workbook();
    fill(workbook.addWorksheet(name));
    return Buffer.from(await workbook.xlsx.writeBuffer());
}

async function docxBuffer(): Promise<Buffer> {
    const doc = new Document({ sections: [{ children: [new Paragraph('Привет')] }] });
    return Packer.toBuffer(doc);
}

async function mutate(data: Buffer, change: (zip: JSZip) => void | Promise<void>): Promise<Buffer> {
    const zip = await JSZip.loadAsync(data);
    await change(zip);
    return zip.generateAsync({ type: 'nodebuffer' });
}

describe('OoxmlPackageValidator', () => {
    const validator = new OoxmlPackageValidator();

    it('принимает корректные xlsx и docx', async () => {
        const xlsx = await xlsxWith((s) => {
            s.getCell('A1').value = 2;
            s.getCell('A2').value = { formula: 'A1*2', result: 4 };
        });
        expect(await validator.validate(xlsx, 'xlsx')).toEqual([]);
        expect(await validator.validate(await docxBuffer(), 'docx')).toEqual([]);
    });

    it('не ZIP даёт not-zip', async () => {
        const problems = await validator.validate(Buffer.from('not a zip at all'), 'xlsx');
        expect(problems.map((p) => p.kind)).toEqual(['not-zip']);
    });

    it('испорченный document.xml даёт bad-xml с именем части', async () => {
        const broken = await mutate(await docxBuffer(), (zip) => {
            zip.file('word/document.xml', '<w:document><w:body></w:document>');
        });
        const problems = await validator.validate(broken, 'docx');
        expect(problems).toHaveLength(1);
        expect(problems[0]?.kind).toBe('bad-xml');
        expect(problems[0]?.detail).toContain('word/document.xml');
    });

    it('удалённая главная часть даёт missing-part', async () => {
        const broken = await mutate(await docxBuffer(), (zip) => {
            zip.remove('word/document.xml');
        });
        const problems = await validator.validate(broken, 'docx');
        expect(problems.some((p) => p.kind === 'missing-part')).toBe(true);
    });

    it('удалённый [Content_Types].xml даёт missing-part', async () => {
        const broken = await mutate(await docxBuffer(), (zip) => {
            zip.remove('[Content_Types].xml');
        });
        const problems = await validator.validate(broken, 'docx');
        expect(problems[0]?.kind).toBe('missing-part');
        expect(problems[0]?.detail).toContain('[Content_Types].xml');
    });

    it('часть, на которую ссылается связь, но которой нет, даёт missing-part', async () => {
        const xlsx = await xlsxWith((s) => {
            s.getCell('A1').value = 1;
        });
        const broken = await mutate(xlsx, (zip) => {
            zip.remove('xl/worksheets/sheet1.xml');
        });
        const problems = await validator.validate(broken, 'xlsx');
        expect(problems.some((p) => p.kind === 'missing-part')).toBe(true);
        expect(problems.find((p) => p.kind === 'missing-part')?.detail).toContain('sheet1.xml');
    });

    it('формула без значения даёт uncalculated-formulas с числом и адресами', async () => {
        const xlsx = await xlsxWith((s) => {
            s.getCell('A1').value = 2;
            s.getCell('B5').value = { formula: 'A1*2' };
            s.getCell('B6').value = { formula: 'A1*3' };
            s.getCell('C1').value = { formula: 'A1', result: 2 };
        });
        const problems = await validator.validate(xlsx, 'xlsx');
        expect(problems).toHaveLength(1);
        expect(problems[0]?.kind).toBe('uncalculated-formulas');
        expect(problems[0]?.detail).toContain('2 ячеек');
        expect(problems[0]?.detail).toContain('Лист!B5');
        expect(problems[0]?.detail).toContain('Лист!B6');
    });

    async function xlsxWithCellXml(cellXml: string): Promise<Buffer> {
        const xlsx = await xlsxWith((s) => {
            s.getCell('B2').value = { formula: 'A1*2', result: 2 };
        });
        return mutate(xlsx, async (zip) => {
            const path = 'xl/worksheets/sheet1.xml';
            const xml = (await zip.file(path)?.async('string')) ?? '';
            zip.file(path, xml.replace(/<c r="B2"[\s\S]*?<\/c>/, cellXml));
        });
    }

    it('пустой <v/> у формулы, как пишет openpyxl, считается непересчитанным', async () => {
        const patched = await xlsxWithCellXml('<c r="B2"><f>A1*2</f><v/></c>');
        const problems = await validator.validate(patched, 'xlsx');
        expect(problems).toHaveLength(1);
        expect(problems[0]?.kind).toBe('uncalculated-formulas');
        expect(problems[0]?.detail).toContain('Лист!B2');
    });

    it('пустой <v></v> без строкового типа считается непересчитанным', async () => {
        const patched = await xlsxWithCellXml('<c r="B2"><f>A1*2</f><v></v></c>');
        expect((await validator.validate(patched, 'xlsx'))[0]?.kind).toBe('uncalculated-formulas');
    });

    it('строковый результат-пустая строка (t="str") считается вычисленным', async () => {
        const patched = await xlsxWithCellXml(
            '<c r="B2" t="str"><f>IF(A2="","",A2)</f><v></v></c>',
        );
        expect(await validator.validate(patched, 'xlsx')).toEqual([]);
    });

    it('ignoreCells исключает ячейки из проверки формул', async () => {
        const xlsx = await xlsxWith((s) => {
            s.getCell('B5').value = { formula: 'A1*2' };
            s.getCell('B6').value = { formula: 'A1*3' };
        });
        expect(await validator.validate(xlsx, 'xlsx', ['Лист!B5', 'Лист!B6'])).toEqual([]);
        const partial = await validator.validate(xlsx, 'xlsx', ['Лист!B5']);
        expect(partial[0]?.detail).toContain('1 ячеек');
        expect(partial[0]?.detail).toContain('Лист!B6');
    });
});
