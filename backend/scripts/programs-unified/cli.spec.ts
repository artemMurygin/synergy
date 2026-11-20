import { describe, expect, it } from 'vitest';
import { linkReport, parseArgs } from './cli';
import type { Manifest } from './manifest';

describe('parseArgs', () => {
    it('разбирает подкоманду, книгу и лист', () => {
        expect(parseArgs(['link', '--book', 'cp', '--sheet', 'БАК/СПЦ'])).toEqual({ command: 'link', book: 'cp', sheet: 'БАК/СПЦ' });
    });

    it.each([[['write', '--book', 'cp', '--sheet', 'СПО']], [['manifest', '--book', 'xx', '--sheet', 'СПО']], [['manifest', '--book', 'cp']]])(
        'отклоняет неверные аргументы %j',
        (argv) => {
            expect(() => parseArgs(argv)).toThrow();
        },
    );
});

describe('linkReport', () => {
    it('считает способы связи по отношениям и долю верных ссылок на МБ', () => {
        const manifest: Manifest = { programs: [], skipped: [], skippedSheets: [] };
        const report = linkReport(
            manifest,
            [
                { id: 'a', row: 1, title: 'A', links: [{ via: 'по ссылке', relation: 'methodical_base', link: { column: 'V', targetSheet: 'МБ СПО', targetRow: 2 } }] },
                { id: 'b', row: 2, title: 'B', links: [{ via: 'по названию (ссылка неверна)', relation: 'methodical_base', link: { column: 'V', targetSheet: 'МБ СПО', targetRow: 4 } }] },
                { id: 'c', row: 3, title: 'C', links: [{ via: 'нет МБ', relation: 'methodical_base' }] },
            ],
            { command: 'link', book: 'cp', sheet: 'СПО' },
        ) as { summary: { byRelation: unknown; methodicalBaseLinks: unknown } };
        expect(report.summary.byRelation).toEqual({ methodical_base: { 'по ссылке': 1, 'по названию (ссылка неверна)': 1, 'нет МБ': 1 } });
        expect(report.summary.methodicalBaseLinks).toEqual({ total: 2, correct: 1 });
    });
});
