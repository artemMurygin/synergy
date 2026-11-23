/**
 * CLI инструментов сводной таблицы (D0–D8). Отчёты `manifest`/`link` — в `price-policy-rag/data/unified/dry-run/`,
 * файлы пачек — в `price-policy-rag/data/unified/batches/<пачка>/`.
 *
 *   npm run programs:unified -- manifest|link --book cp --sheet СПО
 *   npm run programs:unified -- header --batch 01-spo
 *   npm run programs:unified -- extract-input --book cp --sheet СПО --batch 01-spo --chunk 15
 *   npm run programs:unified -- validate|coverage|reconcile --batch 01-spo
 *   npm run programs:unified -- merge|add-fields --batch 01-spo [--dry-run]
 *   npm run programs:unified -- merge --deferred --batch 01-spo [--dry-run]   (дозапись отложенных значений слитой пачки)
 *   npm run programs:unified -- validate --supplement --fields org.name,program.level --batch 01-spo   (дозаполнение слитой пачки)
 *   npm run programs:unified -- merge --supplement --batch 01-spo [--dry-run]   (запись дозаполнения в пустые ячейки)
 *   npm run programs:unified -- fix --batch 01-spo --file fixes.json [--dry-run]   (точечные правки по проверке, с «Происхождением» и reconcile)
 *   npm run programs:unified -- provenance-design [--batch 00-design] [--dry-run]
 *   npm run programs:unified -- service-columns [--dry-run]
 *   npm run programs:unified -- registry [--dry-run]   (лист «Реестр листов»: все листы книг-источников и статус переноса)
 *   npm run programs:unified -- init-target --target courses|reference [--dry-run]   (целевой лист 1б: начальная шапка и словарь, D12)
 *   npm run programs:unified -- header --batch 1b-01-dpo-mti --target courses   (привязка пачки к целевому листу: target.json)
 *   npm run programs:unified -- highlight --programs ПРГ-0579,ПРГ-0580 --color yellow [--dry-run]   (заливка строк программ, значения не меняются)
 */
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { loadBookByUrl, spreadsheetIdOf, type LoadedBook } from './book-loader';
import {
    addFieldsCommand,
    coverageCommand,
    extractInputCommand,
    fixCommand,
    headerCommand,
    initTargetCommand,
    linkOptionsOf,
    mergeCommand,
    mergeDeferredCommand,
    mergeSupplementCommand,
    provenanceDesignCommand,
    reconcileCommand,
    scopedManifest,
    serviceColumnsCommand,
    sourceOf,
    validateCommand,
    type CommandDeps,
} from './commands';
import { serviceAccountTokenProvider, type TokenProvider } from './google-auth';
import { GoogleSheetsGateway } from './google-sheets-gateway';
import { HIGHLIGHT_COLORS, highlightCommand, type RowHighlightGateway } from './highlight';
import { countByStatus, fetchSourceBook, REGISTRY_SHEET, registryCommand, STATUSES, type SourceBook } from './registry';
import type { Manifest } from './manifest';
import { crossedLinks, linkPriceAll, type MbLinkResult } from './price-mb-link';
import { sameSheet } from './sheet-names';
import { SUMMARY } from './summary-table';
import { TARGET_KEYS } from './targets';

const BACKEND_DIR = resolve(__dirname, '../..');
const LINKS_FILE = resolve(BACKEND_DIR, 'src/modules/price-policy-rag/raw-data-liks-list.json');
export const DRY_RUN_DIR = resolve(BACKEND_DIR, 'src/modules/price-policy-rag/data/unified/dry-run');
export const BATCHES_DIR = resolve(BACKEND_DIR, 'src/modules/price-policy-rag/data/unified/batches');

/** Книги из `raw-data-liks-list.json` (D0): короткое имя в CLI -> ключ в файле и имя в «Происхождении». */
export const BOOKS: Readonly<Record<string, { readonly key: string; readonly id: string }>> = {
    cp: { key: 'Основная таблица с данными по Среднему и высшему образованию и все организации которые его предоставляют', id: 'ЦП' },
    theatre: { key: 'Театральный факультет', id: 'ТФ' },
    // change programs-unified-table-extras (1б)
    academy: { key: 'Академия Синергия', id: 'Академия' },
    dpo: { key: 'ДПО', id: 'ДПО' },
    'dpo-mti': { key: 'ДПО МТИ', id: 'ДПО МТИ' },
    short: { key: 'Реестр короткосрочных курсов', id: 'РКК' },
    basta: { key: 'Школа музыки Басты', id: 'Баста' },
};

export const COMMANDS = [
    'manifest',
    'link',
    'header',
    'extract-input',
    'validate',
    'coverage',
    'merge',
    'add-fields',
    'reconcile',
    'provenance-design',
    'service-columns',
    'fix',
    'registry',
    'highlight',
    'init-target',
] as const;
export type Command = (typeof COMMANDS)[number];

export interface CliArgs {
    readonly command: Command;
    readonly book: string;
    readonly sheet: string;
    readonly batch?: string;
    readonly chunk?: number;
    readonly dryRun?: boolean;
    /** `merge --deferred`: дозапись значений, отложенных слиянием (у поля не было колонки). */
    readonly deferred?: boolean;
    /** `validate|merge --supplement`: дозаполнение полей уже слитой пачки (`chunk-NN.supplement.*.json`). */
    readonly supplement?: boolean;
    /** `validate --supplement --fields a,b`: дозаполняемые поля. */
    readonly fields?: string[];
    /** `fix --file`: JSON со списком правок. */
    readonly file?: string;
    /** `highlight --programs a,b`: ID программ, строки которых заливаются. */
    readonly programs?: string[];
    /** `highlight --color`: имя цвета из `HIGHLIGHT_COLORS`. */
    readonly color?: string;
    /** `header|extract-input|init-target --target`: целевой лист сводной таблицы (D12). */
    readonly target?: string;
}

const NEEDS_SHEET: readonly Command[] = ['manifest', 'link', 'extract-input'];
const NEEDS_BATCH: readonly Command[] = ['header', 'extract-input', 'validate', 'coverage', 'merge', 'add-fields', 'reconcile', 'fix'];
const ALLOWS_DRY_RUN: readonly Command[] = ['merge', 'add-fields', 'provenance-design', 'service-columns', 'fix', 'registry', 'highlight', 'init-target'];
const ALLOWS_TARGET: readonly Command[] = ['header', 'extract-input', 'init-target'];

export function parseArgs(argv: readonly string[]): CliArgs {
    const [command, ...rest] = argv;
    if (!COMMANDS.includes(command as Command)) throw new Error(`Подкоманда: ${COMMANDS.join(' | ')}`);
    const cmd = command as Command;
    const options = new Map<string, string>();
    let dryRun = false;
    let deferred = false;
    let supplement = false;
    for (let i = 0; i < rest.length; i++) {
        const flag = rest[i];
        if (flag === '--deferred') {
            if (cmd !== 'merge') throw new Error(`--deferred поддерживается только подкомандой merge`);
            deferred = true;
            continue;
        }
        if (flag === '--supplement') {
            if (cmd !== 'merge' && cmd !== 'validate') throw new Error(`--supplement поддерживается только подкомандами validate и merge`);
            supplement = true;
            continue;
        }
        if (flag === '--dry-run') {
            if (!ALLOWS_DRY_RUN.includes(cmd)) throw new Error(`--dry-run не поддерживается подкомандой ${cmd}`);
            dryRun = true;
            continue;
        }
        const value = rest[i + 1];
        if (!flag.startsWith('--') || value === undefined || value.startsWith('--')) throw new Error(`Ожидается --флаг значение, получено: ${flag}`);
        options.set(flag.slice(2), value);
        i++;
    }
    const book = options.get('book') ?? 'cp';
    const sheet = options.get('sheet') ?? '';
    if (!BOOKS[book]) throw new Error(`--book: ${Object.keys(BOOKS).join(' | ')}`);
    if (NEEDS_SHEET.includes(cmd) && !options.has('book')) throw new Error(`--book: ${Object.keys(BOOKS).join(' | ')}`);
    if (NEEDS_SHEET.includes(cmd) && !sheet) throw new Error('--sheet: имя листа-источника (СПО, БАК/СПЦ, ...)');
    const batch = options.get('batch') ?? (cmd === 'provenance-design' ? '00-design' : undefined);
    if (NEEDS_BATCH.includes(cmd) && !batch) throw new Error('--batch: id пачки (01-spo, ...)');
    if (deferred && supplement) throw new Error('--deferred и --supplement вместе не используются');
    let fields: string[] | undefined;
    if (options.has('fields')) {
        if (!(cmd === 'validate' && supplement)) throw new Error('--fields поддерживается только с validate --supplement');
        fields = (options.get('fields') ?? '').split(',').map((f) => f.trim()).filter(Boolean);
    }
    if (cmd === 'validate' && supplement && !fields?.length) throw new Error('validate --supplement: нужен --fields org.name,program.level');
    if (options.has('file') && cmd !== 'fix') throw new Error('--file поддерживается только подкомандой fix');
    const file = options.get('file');
    if (cmd === 'fix' && !file) throw new Error('fix: нужен --file <правки.json>');
    if ((options.has('programs') || options.has('color')) && cmd !== 'highlight') throw new Error('--programs и --color поддерживаются только подкомандой highlight');
    let programs: string[] | undefined;
    let color: string | undefined;
    if (cmd === 'highlight') {
        programs = (options.get('programs') ?? '').split(',').map((p) => p.trim()).filter(Boolean);
        if (programs.length === 0) throw new Error('highlight: нужен --programs ПРГ-0001,ПРГ-0002');
        color = options.get('color') ?? '';
        if (!HIGHLIGHT_COLORS[color]) throw new Error(`--color: ${Object.keys(HIGHLIGHT_COLORS).join(' | ')}`);
    }
    const target = options.get('target');
    if (target !== undefined && !ALLOWS_TARGET.includes(cmd)) throw new Error(`--target поддерживается только подкомандами ${ALLOWS_TARGET.join(', ')}`);
    if (target !== undefined && !(TARGET_KEYS as readonly string[]).includes(target)) throw new Error(`--target: ${TARGET_KEYS.join(' | ')}`);
    if (cmd === 'init-target' && (target === undefined || target === 'programs')) throw new Error('init-target: нужен --target courses | reference');
    let chunk: number | undefined;
    if (cmd === 'extract-input') {
        chunk = Number(options.get('chunk') ?? '15');
        if (!Number.isInteger(chunk) || chunk < 1) throw new Error('--chunk: целое число программ в чанке, не меньше 1');
    }
    return {
        command: cmd,
        book,
        sheet,
        ...(batch === undefined ? {} : { batch }),
        ...(chunk === undefined ? {} : { chunk }),
        ...(dryRun ? { dryRun } : {}),
        ...(deferred ? { deferred } : {}),
        ...(supplement ? { supplement } : {}),
        ...(fields ? { fields } : {}),
        ...(file ? { file: resolve(file) } : {}),
        ...(programs ? { programs } : {}),
        ...(color ? { color } : {}),
        ...(target ? { target } : {}),
    };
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
            crossed: crossedLinks(programs).map((c) => `${c.relation}: строка ${c.row} <-> ${c.withRow}`),
        },
        programs,
        skipped: manifest.skipped,
    };
}

async function loadBook(bookKey: string): Promise<LoadedBook> {
    const book = BOOKS[bookKey];
    const urls = JSON.parse(await readFile(LINKS_FILE, 'utf8')) as Record<string, string>;
    const url = urls[book.key];
    if (!url) throw new Error(`Нет ссылки «${book.key}» в raw-data-liks-list.json`);
    return loadBookByUrl(book.id, url, serviceAccountTokenProvider(process.env.GOOGLE_SERVICE_ACCOUNT_KEY_FILE, BACKEND_DIR));
}

/** Все книги из `raw-data-liks-list.json` в порядке файла: листы (и скрытые) со значениями. */
async function loadSourceBooks(tokens: TokenProvider): Promise<SourceBook[]> {
    const urls = JSON.parse(await readFile(LINKS_FILE, 'utf8')) as Record<string, string>;
    const books: SourceBook[] = [];
    for (const [name, url] of Object.entries(urls)) {
        const id = spreadsheetIdOf(url);
        if (!id) throw new Error(`Не ссылка на Google-таблицу: ${url}`);
        books.push(await fetchSourceBook(name, id, tokens));
    }
    return books;
}

async function runReport(args: CliArgs): Promise<{ file: string; report: object }> {
    const source = sourceOf(args.sheet, args.book);
    const loaded = await loadBook(args.book);
    const scoped = scopedManifest(loaded, source);
    let report: object;
    if (args.command === 'manifest') {
        report = manifestReport(scoped, args);
    } else {
        const options = linkOptionsOf(loaded);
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

/** Итог подкоманды для печати; `exitCode` != 0 — шаг не прошёл (workflow видит это по коду возврата). */
export async function run(args: CliArgs, deps: CommandDeps & { readonly highlight?: RowHighlightGateway }): Promise<{ summary: unknown; exitCode: number }> {
    const batch = args.batch ?? '';
    const dryRun = args.dryRun === true;
    switch (args.command) {
        case 'manifest':
        case 'link': {
            const { file, report } = await runReport(args);
            return { summary: { ...(report as { summary: object }).summary, file }, exitCode: 0 };
        }
        case 'header':
            return { summary: await headerCommand(deps, { batch, ...(args.target ? { target: args.target } : {}) }), exitCode: 0 };
        case 'init-target': {
            const r = await initTargetCommand(deps, { target: args.target ?? '', dryRun });
            return { summary: { ...r, writes: r.writes.map((w) => `${w.op} ${w.sheet}`) }, exitCode: 0 };
        }
        case 'extract-input': {
            const result = await extractInputCommand(deps, { book: args.book, sheet: args.sheet, batch, chunk: args.chunk ?? 15, ...(args.target ? { target: args.target } : {}) });
            return { summary: result, exitCode: 0 };
        }
        case 'validate': {
            const result = await validateCommand(deps, { batch, ...(args.supplement ? { supplement: { fields: args.fields ?? [] } } : {}) });
            return { summary: result, exitCode: result.missingOutputs.length > 0 ? 1 : 0 };
        }
        case 'coverage': {
            const r = await coverageCommand(deps, { batch });
            const summary = { transferred: r.transferred.length, dropped: r.dropped.length, unparsed: r.unparsed.length, unknown: r.unknown.length, duplicates: r.duplicates.length, rejected: r.rejected, discrepancy: r.discrepancy };
            return { summary, exitCode: r.discrepancy === 0 ? 0 : 2 };
        }
        case 'merge': {
            if (args.deferred) return runDeferred(deps, batch, dryRun);
            if (args.supplement) return runDeferred(deps, batch, dryRun, true);
            const r = await mergeCommand(deps, { batch, dryRun });
            const summary = {
                dryRun,
                programs: r.programs.length,
                newPrograms: r.assigned.filter((a) => !a.existing).map((a) => `${a.programId} <- ${a.manifestId}`),
                existingPrograms: r.assigned.filter((a) => a.existing).map((a) => `${a.programId} <- ${a.manifestId}`),
                plan: r.plan,
                divergent: r.result.divergent,
                skippedUnknownField: r.skippedUnknownField.length,
                excludedByReview: r.excludedByReview.length,
                missingValidated: r.missingValidated,
            };
            return { summary, exitCode: 0 };
        }
        case 'add-fields': {
            const r = await addFieldsCommand(deps, { batch, dryRun });
            return { summary: { dryRun, added: r.added, reused: r.reused, writes: r.writes.map((w) => `${w.op} ${w.sheet}`) }, exitCode: 0 };
        }
        case 'reconcile': {
            const r = await reconcileCommand(deps, { batch });
            const summary = { ok: r.ok, mismatches: r.mismatches.length, missingPrograms: r.missingPrograms, expectedHyperlinks: r.expectedHyperlinks, actualHyperlinks: r.actualHyperlinks };
            return { summary, exitCode: r.ok ? 0 : 2 };
        }
        case 'provenance-design': {
            const r = await provenanceDesignCommand(deps, { batch, dryRun, book: args.book });
            const summary = {
                dryRun,
                matched: r.matches.matches.length,
                unmatched: r.matches.unmatched,
                values: r.entries.length,
                confirmed: r.summary.confirmed,
                diverges: r.summary.diverges,
                notFound: r.summary.notFound,
                originRows: r.originRows,
            };
            return { summary, exitCode: 0 };
        }
        case 'fix': {
            const r = await fixCommand(deps, { batch, file: args.file ?? '', dryRun });
            const show = (e: { cell?: string; fieldId: string; programId: string; actual?: string }): string => `${e.programId} ${e.cell ?? ''} ${e.fieldId}${e.actual ? `: «${e.actual.slice(0, 50)}»` : ''}`;
            const summary: Record<string, unknown> = {
                dryRun,
                fixes: r.fixes,
                written: r.written.map(show),
                alreadyWritten: r.alreadyWritten.length,
                nonEmpty: r.nonEmpty.map(show),
                unexpected: r.unexpected.map(show),
                notFound: r.notFound.map(show),
                noColumn: r.noColumn.map(show),
                originRows: r.originRows,
            };
            if (dryRun) return { summary, exitCode: r.unexpected.length > 0 ? 2 : 0 };
            const rec = await reconcileCommand(deps, { batch });
            summary.reconcile = { ok: rec.ok, mismatches: rec.mismatches.length, missingPrograms: rec.missingPrograms, expectedHyperlinks: rec.expectedHyperlinks, actualHyperlinks: rec.actualHyperlinks };
            return { summary, exitCode: rec.ok ? 0 : 2 };
        }
        case 'registry': {
            if (!deps.registry) throw new Error('registry: не заданы зависимости реестра');
            const r = await registryCommand(deps.registry, { dryRun });
            const byBook: Record<string, number> = {};
            for (const row of r.rows) byBook[row.book] = (byBook[row.book] ?? 0) + 1;
            await mkdir(DRY_RUN_DIR, { recursive: true });
            const file = resolve(DRY_RUN_DIR, 'registry.json');
            await writeFile(file, `${JSON.stringify({ rows: r.rows, warnings: r.warnings }, null, 2)}\n`);
            const summary = {
                dryRun,
                sheet: REGISTRY_SHEET,
                created: r.created,
                sheets: r.rows.length,
                byBook,
                byStatus: countByStatus(r.rows),
                transferredPrograms: r.rows.reduce((sum, row) => sum + (row.transferred ?? 0), 0),
                undecided: r.rows.filter((row) => row.status === STATUSES.undecided).map((row) => `${row.book.slice(0, 40)} / ${row.title}`),
                preservedUserValues: r.preserved,
                warnings: r.warnings,
                file,
            };
            return { summary, exitCode: 0 };
        }
        case 'highlight': {
            if (!deps.highlight) throw new Error('highlight: не задан шлюз заливки');
            const r = await highlightCommand(deps.highlight, { programs: args.programs ?? [], color: args.color ?? '', dryRun });
            return { summary: { dryRun, color: r.color, rows: r.rows.map((x) => `${x.programId}: строка ${x.row}`) }, exitCode: 0 };
        }
        case 'service-columns': {
            const r = await serviceColumnsCommand(deps, { dryRun });
            return { summary: { dryRun, added: r.added, designRows: r.designRows, writes: r.writes.map((w) => `${w.op} ${w.sheet}`) }, exitCode: 0 };
        }
    }
}

/** `merge --deferred|--supplement`: дозапись в пустые ячейки, затем (без --dry-run) reconcile; код 2 — есть расхождения. */
async function runDeferred(deps: CommandDeps, batch: string, dryRun: boolean, supplement = false): Promise<{ summary: unknown; exitCode: number }> {
    const r = await (supplement ? mergeSupplementCommand : mergeDeferredCommand)(deps, { batch, dryRun });
    const summary: Record<string, unknown> = {
        dryRun,
        deferred: r.deferred,
        written: r.written.length,
        alreadyWritten: r.alreadyWritten.length,
        existingProgram: r.existingProgram.length,
        nonEmpty: r.nonEmpty.length,
        ...(r.nonEmpty.length > 0 ? { nonEmptyCells: r.nonEmpty.slice(0, 20).map((e) => `${e.cell} ${e.fieldId}: «${e.actual}», предложено «${e.value}»`) } : {}),
        notFound: r.notFound.length,
        noColumn: r.noColumn.length,
        noColumnByField: r.noColumnByField,
        originRows: r.originRows,
    };
    if (dryRun) return { summary, exitCode: 0 };
    const rec = await reconcileCommand(deps, { batch });
    summary.reconcile = { ok: rec.ok, mismatches: rec.mismatches.length, missingPrograms: rec.missingPrograms, expectedHyperlinks: rec.expectedHyperlinks, actualHyperlinks: rec.actualHyperlinks };
    return { summary, exitCode: rec.ok ? 0 : 2 };
}

async function main(): Promise<void> {
    const envFile = resolve(BACKEND_DIR, '.env');
    if (existsSync(envFile)) process.loadEnvFile(envFile);
    const args = parseArgs(process.argv.slice(2));
    const tokens = serviceAccountTokenProvider(process.env.GOOGLE_SERVICE_ACCOUNT_KEY_FILE, BACKEND_DIR);
    const summaryGateway = new GoogleSheetsGateway(SUMMARY.spreadsheetId, tokens);
    const deps: CommandDeps & { highlight: RowHighlightGateway } = {
        batchesDir: BATCHES_DIR,
        summary: summaryGateway,
        highlight: summaryGateway,
        sheets: summaryGateway,
        loadBook,
        log: (line) => console.log(line),
        registry: {
            gateway: summaryGateway,
            batchesDir: BATCHES_DIR,
            loadBooks: () => loadSourceBooks(tokens),
        },
    };
    const { summary, exitCode } = await run(args, deps);
    console.log(JSON.stringify(summary, null, 2));
    if (args.batch) console.log(`Файлы пачки: ${resolve(BATCHES_DIR, args.batch)}`);
    process.exitCode = exitCode;
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === __filename) {
    main().catch((error: unknown) => {
        console.error(error instanceof Error ? error.message : error);
        process.exitCode = 1;
    });
}
