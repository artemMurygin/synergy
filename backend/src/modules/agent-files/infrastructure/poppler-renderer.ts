import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ConversionFailedError, OfficeTimeoutError } from '../domain/errors';
import { runProcess } from './run-process';

export interface PopplerBinaries {
    pdfinfo: string;
    pdftoppm: string;
    pdftotext: string;
}

export const DEFAULT_POPPLER_BINARIES: PopplerBinaries = {
    pdfinfo: 'pdfinfo',
    pdftoppm: 'pdftoppm',
    pdftotext: 'pdftotext',
};

export interface PopplerPage {
    page: number;
    png: Buffer;
    text: string;
}

/** Обёртка poppler-utils: число страниц, PNG и текст запрошенных страниц PDF. */
export class PopplerRenderer {
    constructor(
        private readonly env: Readonly<Record<string, string>>,
        private readonly binaries: PopplerBinaries = DEFAULT_POPPLER_BINARIES,
    ) {}

    async pageCount(pdf: string, timeoutMs: number): Promise<number> {
        const out = await this.run(this.binaries.pdfinfo, [pdf], timeoutMs);
        const pages = /^Pages:\s+(\d+)/m.exec(out)?.[1];
        if (pages === undefined) throw new ConversionFailedError('файл повреждён');
        return Number(pages);
    }

    /** PNG (только буферы в памяти) и текст страниц `from..to`; `outDir` — временный каталог. */
    async renderPages(
        pdf: string,
        outDir: string,
        range: { from: number; to: number; dpi: number },
        timeoutMs: number,
    ): Promise<PopplerPage[]> {
        const bounds = [String(range.from), String(range.to)];
        await this.run(
            this.binaries.pdftoppm,
            [
                '-png',
                '-r',
                String(range.dpi),
                '-f',
                bounds[0],
                '-l',
                bounds[1],
                pdf,
                join(outDir, 'page'),
            ],
            timeoutMs,
        );
        const pngs = (await readdir(outDir))
            .map((name) => ({ name, page: /^page-0*(\d+)\.png$/.exec(name)?.[1] }))
            .filter((entry): entry is { name: string; page: string } => entry.page !== undefined)
            .map((entry) => ({ name: entry.name, page: Number(entry.page) }))
            .sort((a, b) => a.page - b.page);
        const pages: PopplerPage[] = [];
        for (const { name, page } of pngs) {
            const text = await this.run(
                this.binaries.pdftotext,
                ['-f', String(page), '-l', String(page), '-layout', pdf, '-'],
                timeoutMs,
            );
            pages.push({ page, png: await readFile(join(outDir, name)), text: text.trim() });
        }
        return pages;
    }

    private async run(binary: string, args: string[], timeoutMs: number): Promise<string> {
        const result = await runProcess(binary, args, { timeoutMs, env: this.env });
        if (result.timedOut) throw new OfficeTimeoutError();
        if (result.exitCode !== 0) throw new ConversionFailedError('файл повреждён');
        return result.stdout;
    }
}
