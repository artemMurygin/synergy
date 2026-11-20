/**
 * CLI инструментов сводной таблицы. Только чтение книг; отчёт — JSON в `price-policy-rag/data/unified/dry-run/`.
 *
 *   npm run programs:unified -- manifest --book cp --sheet СПО
 *   npm run programs:unified -- link --book cp --sheet СПО
 */
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { RELATION_OVERRIDES } from '../../src/modules/sheets-qa/sheets-qa.config';
import { loadBookByUrl, type LoadedBook } from './book-loader';
import { serviceAccountTokenProvider } from './google-auth';
import { buildManifest, type Manifest } from './manifest';
import { linkPriceAll, mbRowsOf, type MbLinkResult } from './price-mb-link';
import { sameSheet } from './sheet-names';
import { EXCLUDED_SHEET_NAMES, PRICE_LINK_RULES, PRICE_SOURCES, type SheetSource } from './sources';

const BACKEND_DIR = resolve(__dirname, '../..');
const LINKS_FILE = resolve(BACKEND_DIR, 'src/modules/price-policy-rag/raw-data-liks-list.json');
export const DRY_RUN_DIR = resolve(BACKEND_DIR, 'src/modules/price-policy-rag/data/unified/dry-run');

/** Книги из `raw-data-liks-list.json` (D0): короткое имя в CLI -> ключ в файле и имя в «Происхождении». */
export const BOOKS: Readonly<Record<string, { readonly key: string; readonly id: string }>> = {
    cp: { key: 'Основная таблица с данными по Среднему и высшему образованию и все организации которые его предоставляют', id: 'ЦП' },
    theatre: { key: 'Театральный факультет', id: 'ТФ' },
};

export type Command = 'manifest' | 'link';

export interface CliArgs {
    readonly command: Command;
    readonly book: string;
    readonly sheet: string;
}

export function parseArgs(argv: readonly string[]): CliArgs {
    const [command, ...rest] = argv;
    if (command !== 'manifest' && command !== 'link') throw new Error('Подкоманда: manifest | link');
    const options = new Map<string, string>();
    for (let i = 0; i < rest.length; i += 2) {
        const flag = rest[i];
        const value = rest[i + 1];
        if (!flag?.startsWith('--') || value === undefined) throw new Error(`Ожидается --флаг значение, получено: ${flag ?? ''}`);
        options.set(flag.slice(2), value);
    }
    const book = options.get('book');
    const sheet = options.get('sheet');
    if (!book || !BOOKS[book]) throw new Error(`--book: ${Object.keys(BOOKS).join(' | ')}`);
    if (!sheet) throw new Error('--sheet: имя листа-источника (СПО, БАК/СПЦ, ...)');
    return { command, book, sheet };
}

function sourceOf(sheet: string): SheetSource {
    const source = PRICE_SOURCES.find((s) => sameSheet(s.sheet, sheet));
    if (!source) throw new Error(`Лист «${sheet}» не описан в PRICE_SOURCES`);
    return source;
}

function countBy<T>(items: readonly T[], key: (item: T) => string): Record<string, number> {
    const result: Record<string, number> = {};
    for (const item of items) result[key(item)] = (result[key(item)] ?? 0) + 1;
    return result;
}

export function manifestReport(manifest: Manifest, args: CliArgs): object {
    return {
        command: 'manifest',
        book: args.book,
        sheet: args.sheet,
        summary: {
            programs: manifest.programs.length,
            skipped: manifest.skipped.length,
            skippedByKind: countBy(manifest.skipped, (s) => s.kind),
        },
        programs: manifest.programs,
        skipped: manifest.skipped,
        skippedSheets: manifest.skippedSheets,
    };
}

export interface ProgramLinks {
    readonly id: string;
    readonly row: number;
    readonly title: string;
    readonly links: readonly MbLinkResult[];
}

export function linkReport(manifest: Manifest, programs: readonly ProgramLinks[], args: CliArgs): object {
    const all = programs.flatMap((p) => p.links);
    const byRelation: Record<string, Record<string, number>> = {};
    for (const result of all) {
        byRelation[result.relation] = { ...byRelation[result.relation], [result.via]: (byRelation[result.relation]?.[result.via] ?? 0) + 1 };
    }
    const withLink = all.filter((r) => r.relation === 'methodical_base' && r.link);
    return {
        command: 'link',
        book: args.book,
        sheet: args.sheet,
        summary: {
            programs: manifest.programs.length,
            skipped: manifest.skipped.length,
            skippedByKind: countBy(manifest.skipped, (s) => s.kind),
            byRelation,
            methodicalBaseLinks: {
                total: withLink.length,
                correct: withLink.filter((r) => r.via === 'по ссылке').length,
            },
        },
        programs,
        skipped: manifest.skipped,
    };
}

async function loadBook(args: CliArgs): Promise<LoadedBook> {
    const book = BOOKS[args.book];
    const urls = JSON.parse(await readFile(LINKS_FILE, 'utf8')) as Record<string, string>;
    const url = urls[book.key];
    if (!url) throw new Error(`Нет ссылки «${book.key}» в raw-data-liks-list.json`);
    return loadBookByUrl(book.id, url, serviceAccountTokenProvider(process.env.GOOGLE_SERVICE_ACCOUNT_KEY_FILE, BACKEND_DIR));
}

export async function run(args: CliArgs): Promise<{ file: string; report: object }> {
    const source = sourceOf(args.sheet);
    const loaded = await loadBook(args);
    const manifest = buildManifest([loaded.book], [source]);
    // листы, не относящиеся к источнику, в отчёт пачки не нужны: оставляем только сведения о самом листе
    const scoped: Manifest = {
        ...manifest,
        skippedSheets: manifest.skippedSheets.filter((s) => s.book === '' || sameSheet(s.sheet, source.sheet)),
    };
    let report: object;
    if (args.command === 'manifest') {
        report = manifestReport(scoped, args);
    } else {
        const excluded = new Set([...EXCLUDED_SHEET_NAMES, ...loaded.book.sheets.filter((s) => s.hidden).map((s) => s.name)]);
        const options = {
            links: loaded.links,
            rules: PRICE_LINK_RULES,
            mbRows: mbRowsOf(loaded.book),
            overrides: RELATION_OVERRIDES,
            excludedSheets: excluded,
        };
        const sheet = loaded.book.sheets.find((s) => sameSheet(s.name, source.sheet));
        const programs = scoped.programs.map((p) => ({
            id: p.id,
            row: p.row,
            title: p.title,
            links: linkPriceAll({ ...p, cells: sheet?.rows[p.row - 1] ?? [] }, options),
        }));
        report = linkReport(scoped, programs, args);
    }
    await mkdir(DRY_RUN_DIR, { recursive: true });
    const file = resolve(DRY_RUN_DIR, `${args.book}-${args.sheet.replace(/[/\\]/g, '_')}-${args.command}.json`);
    await writeFile(file, `${JSON.stringify(report, null, 2)}\n`);
    return { file, report };
}

async function main(): Promise<void> {
    const envFile = resolve(BACKEND_DIR, '.env');
    if (existsSync(envFile)) process.loadEnvFile(envFile);
    const args = parseArgs(process.argv.slice(2));
    const { file, report } = await run(args);
    console.log(JSON.stringify((report as { summary: unknown }).summary, null, 2));
    console.log(`Отчёт: ${file}`);
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === __filename) {
    main().catch((error: unknown) => {
        console.error(error instanceof Error ? error.message : error);
        process.exitCode = 1;
    });
}
