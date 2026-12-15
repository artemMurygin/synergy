import { Document, Packer, Paragraph } from 'docx';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { OoxmlPackageValidator } from '../../infrastructure/ooxml-package-validator';
import type { OfficeFileKind } from '../../domain/verification/office-file-kind';

async function xlsxBuffer(): Promise<Buffer> {
    const workbook = new ExcelJS.Workbook();
    workbook.addWorksheet('Лист').getCell('A1').value = 1;
    return Buffer.from(await workbook.xlsx.writeBuffer());
}

async function docxBuffer(): Promise<Buffer> {
    return Packer.toBuffer(new Document({ sections: [{ children: [new Paragraph('Привет')] }] }));
}

async function mutate(data: Buffer, change: (zip: JSZip) => void): Promise<Buffer> {
    const zip = await JSZip.loadAsync(data);
    change(zip);
    return zip.generateAsync({ type: 'nodebuffer' });
}

function texts(issues: { toText(): string }[]): string[] {
    return issues.map((i) => i.toText());
}

describe('OoxmlPackageValidator', () => {
    const validator = new OoxmlPackageValidator();
    const check = (file: Buffer, kind: OfficeFileKind): ReturnType<typeof validator.validate> =>
        validator.validate({ file, kind });

    it('принимает корректные xlsx и docx', async () => {
        expect(await check(await xlsxBuffer(), 'spreadsheet')).toEqual([]);
        expect(await check(await docxBuffer(), 'document')).toEqual([]);
    });

    it('принимает xlsx с формулой без значения: проверка формул не входит в структуру', async () => {
        const workbook = new ExcelJS.Workbook();
        workbook.addWorksheet('Лист').getCell('A1').value = { formula: '1+1' };
        const file = Buffer.from(await workbook.xlsx.writeBuffer());
        expect(await check(file, 'spreadsheet')).toEqual([]);
    });

    it('не архив: «файл повреждён»', async () => {
        const issues = await check(Buffer.from('not a zip at all'), 'spreadsheet');
        expect(issues).toHaveLength(1);
        expect(issues[0]?.toText()).toContain('файл повреждён:');
        expect(issues[0]?.source).toBe('deterministic');
    });

    it('испорченный XML части называет часть', async () => {
        const broken = await mutate(await docxBuffer(), (zip) => {
            zip.file('word/document.xml', '<w:document><w:body></w:document>');
        });
        const issues = texts(await check(broken, 'document'));
        expect(issues).toHaveLength(1);
        expect(issues[0]).toContain('файл повреждён:');
        expect(issues[0]).toContain('word/document.xml');
    });

    it.each([
        ['document', 'word/document.xml', docxBuffer],
        ['spreadsheet', 'xl/workbook.xml', xlsxBuffer],
    ] as const)('нет главной части %s: %s', async (kind, part, build) => {
        const broken = await mutate(await build(), (zip) => {
            zip.remove(part);
        });
        expect(texts(await check(broken, kind)).join('\n')).toContain(part);
    });

    it('нет ppt/presentation.xml у presentation', async () => {
        const zip = new JSZip();
        zip.file('[Content_Types].xml', '<Types/>');
        zip.file('_rels/.rels', '<Relationships/>');
        const file = await zip.generateAsync({ type: 'nodebuffer' });
        expect(texts(await check(file, 'presentation')).join('\n')).toContain(
            'ppt/presentation.xml',
        );
    });

    it('нет [Content_Types].xml и _rels/.rels', async () => {
        const broken = await mutate(await docxBuffer(), (zip) => {
            zip.remove('[Content_Types].xml');
            zip.remove('_rels/.rels');
        });
        const text = texts(await check(broken, 'document')).join('\n');
        expect(text).toContain('[Content_Types].xml');
        expect(text).toContain('_rels/.rels');
    });

    it('связь на отсутствующую часть: называет часть и файл связей', async () => {
        const broken = await mutate(await xlsxBuffer(), (zip) => {
            zip.remove('xl/worksheets/sheet1.xml');
        });
        const text = texts(await check(broken, 'spreadsheet')).join('\n');
        expect(text).toContain('xl/worksheets/sheet1.xml');
        expect(text).toContain('файл повреждён:');
    });

    it('внешние связи не проверяются на существование', async () => {
        const ok = await mutate(await docxBuffer(), (zip) => {
            zip.file(
                'word/_rels/document.xml.rels',
                '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
                    '<Relationship Id="rId9" Type="x" Target="https://example.com" TargetMode="External"/></Relationships>',
            );
        });
        expect(await check(ok, 'document')).toEqual([]);
    });
});
