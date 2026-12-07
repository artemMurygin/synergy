import { chmod, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ConversionTarget } from '../../domain/conversion-target';
import { ConversionFailedError } from '../../domain/errors';
import { WorkspaceFileName } from '../../domain/workspace-file-name';
import { LibreOfficeEngine } from '../../infrastructure/libreoffice-engine';
import { PopplerRenderer } from '../../infrastructure/poppler-renderer';
import { InMemoryStorage, TempExecInspector } from '../support/office-engine-doubles';

const name = (value: string): WorkspaceFileName => WorkspaceFileName.of(value);

async function xlsx(cells: Record<string, ExcelJS.CellValue>): Promise<Buffer> {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Лист1');
    for (const [address, value] of Object.entries(cells)) ws.getCell(address).value = value;
    return Buffer.from(await wb.xlsx.writeBuffer());
}

/** Поддельные бинарники: проверяем оркестрацию без установленного LibreOffice. */
describe('LibreOfficeEngine (поддельные soffice и poppler)', () => {
    let bin: string;
    let storage: InMemoryStorage;
    let inspector: TempExecInspector;

    beforeEach(async () => {
        bin = await mkdtemp(join(tmpdir(), 'fake-office-bin-'));
        storage = new InMemoryStorage();
        inspector = new TempExecInspector();
    });
    afterEach(async () => {
        await rm(bin, { recursive: true, force: true });
        await inspector.dispose();
    });

    async function script(file: string, body: string): Promise<string> {
        const path = join(bin, file);
        await writeFile(path, `#!/bin/sh\n${body}\n`);
        await chmod(path, 0o755);
        return path;
    }

    /** Подделка soffice: `<outdir>/in.<fmt>` = содержимое файла-ответа (или ничего, как на битом файле). */
    async function fakeSoffice(answer: string | null): Promise<string> {
        return script(
            'soffice',
            `fmt=""; outdir=""
while [ $# -gt 0 ]; do case "$1" in --convert-to) fmt="$2"; shift;; --outdir) outdir="$2"; shift;; esac; shift; done
${answer === null ? 'exit 0' : `cp "${answer}" "$outdir/in.$fmt"`}`,
        );
    }

    function engine(sofficeBinary: string, poppler?: PopplerRenderer): LibreOfficeEngine {
        return new LibreOfficeEngine(
            storage,
            inspector,
            poppler ?? new PopplerRenderer({ PATH: process.env.PATH ?? '' }),
            {
                convertTimeoutMs: 5000,
                renderTimeoutMs: 5000,
                renderDpi: 100,
                recalcMaxLocations: 50,
                sofficeBinary,
            },
        );
    }

    it('recalc: переносит значения из пересчитанной копии в исходник через storage.write', async () => {
        const original = await xlsx({
            A1: 2,
            A2: 3,
            B1: { formula: 'SUM(A1:A2)' },
        });
        const recalculated = await xlsx({
            A1: 2,
            A2: 3,
            B1: { formula: 'SUM(A1:A2)', result: 5 },
        });
        const answer = join(bin, 'answer.xlsx');
        await writeFile(answer, recalculated);
        storage.files.set('t.xlsx', original);

        const report = await engine(await fakeSoffice(answer)).recalc('ws', name('t.xlsx'));

        expect(report.status).toBe('success');
        expect(report.totalFormulas).toBe(1);
        expect(storage.writes).toEqual(['t.xlsx']);
        const zip = await JSZip.loadAsync(storage.files.get('t.xlsx') ?? Buffer.alloc(0));
        expect(await zip.file('xl/worksheets/sheet1.xml')?.async('string')).toMatch(
            /<f>SUM\(A1:A2\)<\/f><v>5<\/v>/,
        );
        expect(
            (await readdir(await inspector.execDir())).filter((n) => n.startsWith('op-')),
        ).toEqual([]);
    });

    it('convert: результат сохраняется под outName', async () => {
        const answer = join(bin, 'answer.pdf');
        await writeFile(answer, '%PDF-fake');
        storage.files.set('a.docx', Buffer.from('docx'));

        await engine(await fakeSoffice(answer)).convert(
            'ws',
            name('a.docx'),
            ConversionTarget.for('docx', 'pdf'),
            name('a.pdf'),
        );

        expect(storage.files.get('a.pdf')?.toString()).toBe('%PDF-fake');
    });

    it('битый файл (нет результата) даёт ConversionFailedError', async () => {
        storage.files.set('bad.docx', Buffer.from('мусор'));

        const run = engine(await fakeSoffice(null)).convert(
            'ws',
            name('bad.docx'),
            ConversionTarget.for('docx', 'pdf'),
            name('bad.pdf'),
        );

        await expect(run).rejects.toBeInstanceOf(ConversionFailedError);
        await expect(run).rejects.toThrow('не удалось сконвертировать: файл повреждён');
        expect(storage.writes).toEqual([]);
    });

    it('render: pdfinfo -> pdftoppm -f -l -> pdftotext; PNG только в памяти', async () => {
        const answer = join(bin, 'answer.pdf');
        await writeFile(answer, '%PDF-fake');
        storage.files.set('a.docx', Buffer.from('docx'));
        const calls = join(bin, 'calls.txt');
        const pdfinfo = await script('pdfinfo', `echo "Pages:          3"`);
        const pdftoppm = await script(
            'pdftoppm',
            `echo "pdftoppm $*" >> "${calls}"
prefix=""; for a in "$@"; do prefix="$a"; done
printf 'PNG2' > "\${prefix}-2.png"; printf 'PNG3' > "\${prefix}-3.png"`,
        );
        const pdftotext = await script(
            'pdftotext',
            `echo "pdftotext $*" >> "${calls}"\nwhile [ $# -gt 0 ]; do [ "$1" = "-f" ] && p="$2"; shift; done; echo "текст страницы $p"`,
        );
        const poppler = new PopplerRenderer(
            { PATH: process.env.PATH ?? '' },
            { pdfinfo, pdftoppm, pdftotext },
        );

        const result = await engine(await fakeSoffice(answer), poppler).render(
            'ws',
            name('a.docx'),
            {
                from: 2,
                to: 9,
            },
        );

        expect(result.pageCount).toBe(3);
        expect(result.pages.map((p) => [p.page, p.png.toString(), p.text])).toEqual([
            [2, 'PNG2', 'текст страницы 2'],
            [3, 'PNG3', 'текст страницы 3'],
        ]);
        const log = await import('node:fs/promises').then((fs) => fs.readFile(calls, 'utf8'));
        expect(log).toContain('-png -r 100 -f 2 -l 3');
        expect(storage.writes).toEqual([]);
    });
});
