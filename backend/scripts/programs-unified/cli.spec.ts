import { describe, expect, it } from 'vitest';
import { linkReport, parseArgs } from './cli';
import type { Manifest } from './manifest';

describe('parseArgs', () => {
    it('разбирает подкоманду, книгу и лист', () => {
        expect(parseArgs(['link', '--book', 'cp', '--sheet', 'БАК/СПЦ'])).toEqual({ command: 'link', book: 'cp', sheet: 'БАК/СПЦ' });
    });

    it('extract-input: пачка и размер чанка (по умолчанию 15)', () => {
        expect(parseArgs(['extract-input', '--book', 'cp', '--sheet', 'СПО', '--batch', '01-spo', '--chunk', '10'])).toMatchObject({ batch: '01-spo', chunk: 10 });
        expect(parseArgs(['extract-input', '--book', 'cp', '--sheet', 'СПО', '--batch', '01-spo']).chunk).toBe(15);
    });

    it('--dry-run — флаг без значения; provenance-design по умолчанию пачка 00-design', () => {
        expect(parseArgs(['merge', '--batch', '01-spo', '--dry-run'])).toMatchObject({ command: 'merge', batch: '01-spo', dryRun: true });
        expect(parseArgs(['provenance-design', '--dry-run'])).toMatchObject({ batch: '00-design', dryRun: true, book: 'cp' });
        expect(parseArgs(['validate', '--batch', '01-spo']).dryRun).toBeUndefined();
    });

    it('merge --deferred [--dry-run]: дозапись отложенных значений', () => {
        expect(parseArgs(['merge', '--deferred', '--batch', '01-spo', '--dry-run'])).toMatchObject({ command: 'merge', batch: '01-spo', deferred: true, dryRun: true });
        expect(parseArgs(['merge', '--batch', '01-spo']).deferred).toBeUndefined();
    });

    it('fix --file [--dry-run]: точечные правки, путь файла абсолютный', () => {
        const args = parseArgs(['fix', '--batch', '01-spo', '--file', 'fixes.json', '--dry-run']);
        expect(args).toMatchObject({ command: 'fix', batch: '01-spo', dryRun: true });
        expect(args.file).toMatch(/^\/.*fixes\.json$/);
    });

    it('validate|merge --supplement: дозаполнение полей слитой пачки', () => {
        expect(parseArgs(['validate', '--supplement', '--fields', 'org.name, program.level', '--batch', '01-spo'])).toMatchObject({
            command: 'validate',
            supplement: true,
            fields: ['org.name', 'program.level'],
        });
        expect(parseArgs(['merge', '--supplement', '--batch', '01-spo', '--dry-run'])).toMatchObject({ command: 'merge', supplement: true, dryRun: true });
    });

    it('highlight --programs --color [--dry-run]: заливка строк программ', () => {
        expect(parseArgs(['highlight', '--programs', 'ПРГ-0579, ПРГ-0580', '--color', 'yellow', '--dry-run'])).toMatchObject({
            command: 'highlight',
            programs: ['ПРГ-0579', 'ПРГ-0580'],
            color: 'yellow',
            dryRun: true,
        });
    });

    it.each([
        [['highlight', '--color', 'yellow']],
        [['highlight', '--programs', 'ПРГ-0001']],
        [['highlight', '--programs', 'ПРГ-0001', '--color', 'red']],
        [['merge', '--batch', '01-spo', '--programs', 'ПРГ-0001']],
        [['validate', '--supplement', '--batch', '01-spo']],
        [['validate', '--fields', 'org.name', '--batch', '01-spo']],
        [['coverage', '--supplement', '--batch', '01-spo']],
        [['merge', '--supplement', '--deferred', '--batch', '01-spo']],
        [['write', '--book', 'cp', '--sheet', 'СПО']],
        [['manifest', '--book', 'xx', '--sheet', 'СПО']],
        [['manifest', '--book', 'cp']],
        [['validate']],
        [['validate', '--batch', '01-spo', '--dry-run']],
        [['extract-input', '--book', 'cp', '--sheet', 'СПО', '--batch', 'b', '--chunk', '0']],
        [['merge', '--batch']],
        [['add-fields', '--deferred', '--batch', '01-spo']],
        [['fix', '--batch', '01-spo']],
        [['fix', '--file', 'f.json']],
        [['merge', '--batch', '01-spo', '--file', 'f.json']],
    ])('отклоняет неверные аргументы %j', (argv) => {
        expect(() => parseArgs(argv)).toThrow();
    });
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
