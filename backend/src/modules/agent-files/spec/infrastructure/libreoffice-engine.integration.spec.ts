import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, writeFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Document, Packer, PageBreak, Paragraph } from 'docx';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ConversionTarget } from '../../domain/conversion-target';
import { ConversionFailedError } from '../../domain/errors';
import { WorkspaceFileName } from '../../domain/workspace-file-name';
import { LibreOfficeEngine } from '../../infrastructure/libreoffice-engine';
import { PopplerRenderer } from '../../infrastructure/poppler-renderer';
import { InMemoryStorage, TempExecInspector } from '../support/office-engine-doubles';

function available(binary: string): boolean {
    try {
        execFileSync('which', [binary], { stdio: 'ignore' });
        return true;
    } catch {
        return false;
    }
}

const HAVE_BINARIES = available('soffice') && available('pdftoppm') && available('pdfinfo');
const name = (value: string): WorkspaceFileName => WorkspaceFileName.of(value);
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

describe.skipIf(!HAVE_BINARIES)('LibreOfficeEngine (soffice + poppler)', () => {
    let storage: InMemoryStorage;
    let inspector: TempExecInspector;
    let engine: LibreOfficeEngine;
    let scratch: string;

    beforeAll(async () => {
        scratch = await mkdtemp(join(tmpdir(), 'lo-engine-it-'));
        storage = new InMemoryStorage();
        inspector = new TempExecInspector();
        engine = new LibreOfficeEngine(
            storage,
            inspector,
            new PopplerRenderer({ PATH: process.env.PATH ?? '' }),
            {
                convertTimeoutMs: 60_000,
                renderTimeoutMs: 90_000,
                renderDpi: 100,
                recalcMaxLocations: 50,
            },
        );
    });
    afterAll(async () => {
        await rm(scratch, { recursive: true, force: true });
        await inspector.dispose();
    });

    async function twoPageDocx(): Promise<Buffer> {
        const doc = new Document({
            sections: [
                {
                    children: [
                        new Paragraph('Первая страница'),
                        new Paragraph({ children: [new PageBreak()] }),
                        new Paragraph('Вторая страница'),
                    ],
                },
            ],
        });
        return Packer.toBuffer(doc);
    }

    /** xls/doc из LibreOffice: исходный формат для проверки конвертации. */
    async function viaLibreOffice(data: Buffer, from: string, to: string): Promise<Buffer> {
        const input = join(scratch, `seed.${from}`);
        await writeFile(input, data);
        execFileSync('soffice', ['--headless', '--convert-to', to, '--outdir', scratch, input], {
            stdio: 'ignore',
        });
        return readFile(join(scratch, `seed.${to}`));
    }

    it('recalc: =SUM и =B2/C2 при пустой C2', async () => {
        const wb = new ExcelJS.Workbook();
        const ws = wb.addWorksheet('Лист1');
        ws.getCell('A1').value = 2;
        ws.getCell('A2').value = 3;
        ws.getCell('A3').value = { formula: 'SUM(A1:A2)' };
        ws.getCell('B2').value = 10;
        ws.getCell('D2').value = { formula: 'B2/C2' };
        storage.files.set('calc.xlsx', Buffer.from(await wb.xlsx.writeBuffer()));

        const report = await engine.recalc('ws', name('calc.xlsx'));

        expect(report.totalFormulas).toBe(2);
        expect(report.errors['#DIV/0!'].locations).toEqual(['Лист1!D2']);
        const zip = await JSZip.loadAsync(storage.files.get('calc.xlsx') ?? Buffer.alloc(0));
        expect(await zip.file('xl/worksheets/sheet1.xml')?.async('string')).toMatch(
            /<f>SUM\(A1:A2\)<\/f><v>5<\/v>/,
        );
    });

    it('render: docx из двух страниц -> pageCount 2 и PNG', async () => {
        storage.files.set('two.docx', await twoPageDocx());

        const result = await engine.render('ws', name('two.docx'), { from: 1, to: 2 });

        expect(result.pageCount).toBe(2);
        expect(result.pages).toHaveLength(2);
        expect(result.pages[0]?.png.subarray(0, 8).equals(PNG_SIGNATURE)).toBe(true);
        expect(result.pages[0]?.text).toContain('Первая');
    });

    it('convert: doc -> docx', async () => {
        storage.files.set('old.doc', await viaLibreOffice(await twoPageDocx(), 'docx', 'doc'));

        await engine.convert(
            'ws',
            name('old.doc'),
            ConversionTarget.for('doc', 'docx'),
            name('old.docx'),
        );

        const zip = await JSZip.loadAsync(storage.files.get('old.docx') ?? Buffer.alloc(0));
        expect(zip.file('word/document.xml')).not.toBeNull();
    });

    it('convert: xls (без исполнения макросов профиль LO) -> xlsx', async () => {
        const wb = new ExcelJS.Workbook();
        wb.addWorksheet('Лист1').getCell('A1').value = 1;
        const xls = await viaLibreOffice(Buffer.from(await wb.xlsx.writeBuffer()), 'xlsx', 'xls');
        storage.files.set('old.xls', xls);

        await engine.convert(
            'ws',
            name('old.xls'),
            ConversionTarget.for('xls', 'xlsx'),
            name('old.xlsx'),
        );

        const zip = await JSZip.loadAsync(storage.files.get('old.xlsx') ?? Buffer.alloc(0));
        expect(zip.file('xl/workbook.xml')).not.toBeNull();
    });

    it('мусорный файл -> ConversionFailedError', async () => {
        storage.files.set('junk.docx', Buffer.from('это не документ'));

        await expect(
            engine.convert(
                'ws',
                name('junk.docx'),
                ConversionTarget.for('docx', 'pdf'),
                name('junk.pdf'),
            ),
        ).rejects.toBeInstanceOf(ConversionFailedError);
    });
});
