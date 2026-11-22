/**
 * Подкоманды CLI пачек заполнения сводной таблицы (D6–D8). Все шаги детерминированные, без LLM: агенты только
 * пишут `chunk-NN.output.json`, остальное — здесь. Доступ к Google — через `CommandDeps` (в тестах — заглушки).
 */
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { RELATION_OVERRIDES } from '../../src/modules/sheets-qa/sheets-qa.config';
import type { LoadedBook } from './book-loader';
import { validateChunk, type ChunkOutput, type ValidatedChunk } from './chunk-validate';
import { buildCoverageReport, type BatchEntry, type CoverageReport } from './coverage-report';
import { designProgramsOf, designSheetOf, dictionaryValuesOf, matchDesignPrograms, type DesignMatchResult, type DictionaryValues } from './design-match';
import { designProvenance, provenanceOriginRow, summarizeProvenance, type ProvenanceEntry } from './design-provenance';
import { buildChunkInputs, chunkFile, headerRowsOf, type ChunkInput } from './extract-input';
import { applyFieldInsertion, buildHeader, HEADER_OFFSET, insertFields, SHEET_ROWS, type DictionaryField, type Header, type HeaderGateway, type LayoutColumn } from './header';
import { buildManifest, type Manifest, type ManifestProgram } from './manifest';
import { mbRowsOf, type MbLinkOptions } from './price-mb-link';
import { reconcile, type ReconcileReport } from './reconcile';
import type { RegistryDeps } from './registry';
import {
    BATCH_COLUMN,
    DIVERGES_NOTE,
    lastFilledRow,
    mergeBatch,
    originRow,
    RevisionConflictError,
    revisionOf,
    STATUS_COLUMN,
    STATUS_REVIEWED,
    type BatchProgram,
    type BatchValue,
    type CellLink,
    type CellWrite,
    type MergeResult,
    type SheetGrid,
    type SheetsGateway,
} from './sheet-merge';
import { sameSheet } from './sheet-names';
import { EXCLUDED_SHEET_NAMES, EXTRA_SOURCES, PRICE_LINK_RULES, PRICE_SOURCES, type SheetSource } from './sources';
import {
    DESIGN_BATCH,
    DICTIONARY_TARGET_COLUMN,
    dictionaryRow,
    fieldsOf,
    isDictionaryRowOf,
    headerColumns,
    layoutOf,
    maxProgramNumber,
    programId,
    SERVICE_FIELDS,
    SUMMARY,
    type FieldInfo,
    type HeaderColumn,
} from './summary-table';
import { resolveBatchTarget, TARGETS, type Target } from './targets';
import { cellRef, columnIndex, columnLetter } from './types';

/** Операции над сводной таблицей. */
export interface SummaryGateway extends SheetsGateway, HeaderGateway {
    writeRange(sheet: string, startRow: number, startColumn: number, rows: string[][]): Promise<void>;
    /** Точечная запись ячеек (со ссылками); соседние ячейки не трогаются. */
    writeCells(sheet: string, cells: readonly CellWrite[]): Promise<void>;
}

export interface CommandDeps {
    /** Папка пачек `price-policy-rag/data/unified/batches`. */
    readonly batchesDir: string;
    readonly summary: SummaryGateway;
    /** Книга по короткому имени (`cp`) из `raw-data-liks-list.json`. */
    readonly loadBook: (book: string) => Promise<LoadedBook>;
    readonly log: (line: string) => void;
    /** Подкоманда `registry`: лист «Реестр листов» и книги-источники. */
    readonly registry?: RegistryDeps;
    /** Подкоманда `init-target`: поиск и создание листа сводной таблицы. */
    readonly sheets?: { sheetState(title: string): Promise<unknown>; addSheet(title: string): Promise<number> };
}

export interface Write {
    readonly op: 'appendRows' | 'insertColumns' | 'writeHeader' | 'writeRange' | 'writeCells';
    readonly sheet: string;
    readonly detail: Record<string, unknown>;
}

/** Записывает план записи; с `apply` ещё и выполняет её. Чтение — всегда из живой таблицы. */
export class RecordingGateway implements SummaryGateway {
    readonly writes: Write[] = [];
    constructor(
        private readonly inner: SummaryGateway,
        private readonly apply: boolean,
    ) {}

    readGrid(sheet: string): Promise<SheetGrid> {
        return this.inner.readGrid(sheet);
    }

    async appendRows(sheet: string, startRow: number, rows: string[][], links: readonly CellLink[] = []): Promise<void> {
        this.writes.push({ op: 'appendRows', sheet, detail: { startRow, rows, links } });
        if (this.apply) await this.inner.appendRows(sheet, startRow, rows, links);
    }

    async insertColumns(sheet: string, index: number, count: number): Promise<void> {
        this.writes.push({ op: 'insertColumns', sheet, detail: { index, column: columnLetter(index), count } });
        if (this.apply) await this.inner.insertColumns(sheet, index, count);
    }

    async writeHeader(sheet: string, header: Header): Promise<void> {
        this.writes.push({ op: 'writeHeader', sheet, detail: { width: header.rows[0]?.length ?? 0, merges: header.merges.length } });
        if (this.apply) await this.inner.writeHeader(sheet, header);
    }

    async writeRange(sheet: string, startRow: number, startColumn: number, rows: string[][]): Promise<void> {
        this.writes.push({ op: 'writeRange', sheet, detail: { startRow, startColumn: columnLetter(startColumn), rows } });
        if (this.apply) await this.inner.writeRange(sheet, startRow, startColumn, rows);
    }

    async writeCells(sheet: string, cells: readonly CellWrite[]): Promise<void> {
        this.writes.push({ op: 'writeCells', sheet, detail: { cells: cells.map((c) => `${columnLetter(c.column)}${c.row}`) } });
        if (this.apply) await this.inner.writeCells(sheet, cells);
    }
}

// ---------- файлы пачки ----------

export function batchDir(deps: CommandDeps, batch: string): string {
    if (!/^[\w.-]+$/.test(batch)) throw new Error(`Недопустимое имя пачки: «${batch}»`);
    return join(deps.batchesDir, batch);
}

async function writeJson(file: string, data: unknown): Promise<void> {
    await writeFile(file, `${JSON.stringify(data, null, 2)}\n`);
}

async function readJson<T>(file: string): Promise<T> {
    return JSON.parse(await readFile(file, 'utf8')) as T;
}

async function readJsonIfExists<T>(file: string): Promise<T | undefined> {
    return existsSync(file) ? readJson<T>(file) : undefined;
}

/** Номера чанков по файлам `chunk-NN.<kind>.json`. */
async function chunkNumbers(dir: string, kind: string): Promise<number[]> {
    if (!existsSync(dir)) return [];
    const pattern = new RegExp(`^chunk-(\\d+)\\.${kind.replace(/\./g, '\\.')}\\.json$`);
    return (await readdir(dir))
        .map((name) => pattern.exec(name)?.[1])
        .filter((n): n is string => n !== undefined)
        .map(Number)
        .sort((a, b) => a - b);
}

function csv(rows: readonly (readonly string[])[]): string {
    const cell = (v: string): string => (/[",\n\r;]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
    return `${rows.map((r) => r.map(cell).join(',')).join('\n')}\n`;
}

const ORIGIN_HEADER = ['ID программы', 'ID поля', 'Значение', 'Источник', 'Способ', 'Примечание', 'Пачка'];

// ---------- общее ----------

/**
 * Лист-источник: сначала листы второго прогона книги (`EXTRA_SOURCES`), затем прайсы первого (`PRICE_SOURCES`).
 * Пробелы по краям имени («ЦИ и Соло ») можно не указывать, если лист однозначен.
 */
export function sourceOf(sheet: string, book?: string): SheetSource {
    const pool = [...(book === undefined ? Object.values(EXTRA_SOURCES).flat() : (EXTRA_SOURCES[book] ?? [])), ...PRICE_SOURCES];
    const source = pool.find((s) => sameSheet(s.sheet, sheet)) ?? pool.find((s) => s.sheet.trim() === sheet.trim());
    if (!source) throw new Error(`Лист «${sheet}» не описан в EXTRA_SOURCES${book ? `[${book}]` : ''} и PRICE_SOURCES`);
    return source;
}

/** Целевой лист пачки (`target.json`, D12); `requested` — из `--target`. */
export function batchTarget(deps: CommandDeps, batch: string, requested?: string): Promise<Target> {
    return resolveBatchTarget(batchDir(deps, batch), requested);
}

/** Манифест одного листа: в отчёт попадают только сведения о самом листе. */
export function scopedManifest(loaded: LoadedBook, source: SheetSource): Manifest {
    const manifest = buildManifest([loaded.book], [source]);
    return { ...manifest, skippedSheets: manifest.skippedSheets.filter((s) => s.book === '' || sameSheet(s.sheet, source.sheet)) };
}

export function linkOptionsOf(loaded: LoadedBook): MbLinkOptions {
    const excluded = new Set([...EXCLUDED_SHEET_NAMES, ...loaded.book.sheets.filter((s) => s.hidden).map((s) => s.name)]);
    return { links: loaded.links, rules: PRICE_LINK_RULES, mbRows: mbRowsOf(loaded.book), overrides: RELATION_OVERRIDES, excludedSheets: excluded };
}

function rowCellsOf(loaded: LoadedBook): (sheet: string, row: number) => readonly string[] {
    return (sheet, row) => loaded.book.sheets.find((s) => sameSheet(s.name, sheet))?.rows[row - 1] ?? [];
}

/**
 * Шапку можно перегенерировать (`buildHeader`), только если она совпадает с живой: иначе вставка колонок
 * испортила бы строки шапки, которые эксперт правил руками. Строка-подпись (`SHEET_ROWS.entityRow`) не сравнивается.
 */
export function assertHeaderReproducible(grid: SheetGrid, columns: readonly HeaderColumn[]): void {
    const { layout, dictionary } = layoutOf(columns);
    const { rows } = buildHeader(layout, dictionary);
    const diffs: string[] = [];
    rows.forEach((row, r) => {
        row.forEach((value, c) => {
            const actual = grid.rows[HEADER_OFFSET + r]?.[c]?.value ?? '';
            if (actual.trim() !== value.trim()) diffs.push(`${columnLetter(c)}${HEADER_OFFSET + r + 1}: «${actual}» -> «${value}»`);
        });
    });
    if (diffs.length > 0) throw new Error(`Шапка не воспроизводится из словаря, запись остановлена:\n${diffs.slice(0, 20).join('\n')}`);
}

/** Сопоставление программ дизайна со строками прайса (тем же манифестом, что у пачек). */
export function designMatchesOf(loaded: LoadedBook, grid: SheetGrid, sheets?: readonly string[]): { manifest: Manifest; result: DesignMatchResult } {
    const sources = PRICE_SOURCES.filter((s) => !sheets || sheets.some((name) => sameSheet(name, s.sheet)));
    const manifest = buildManifest([loaded.book], sources);
    return { manifest, result: matchDesignPrograms(designProgramsOf(grid), manifest.programs, rowCellsOf(loaded)) };
}

// ---------- header ----------

/** Файл словаря эксперта (значения справочников по строкам дизайна) в папке пачки. */
export const DICTIONARY_VALUES_FILE = 'dictionary-values.json';

export async function headerCommand(
    deps: CommandDeps,
    args: { batch: string; target?: string },
): Promise<{ file: string; fields: number; dictionary: Record<string, string[]>; target: string; sheet: string; idPrefix: string }> {
    const dir = batchDir(deps, args.batch);
    await mkdir(dir, { recursive: true });
    const target = await batchTarget(deps, args.batch, args.target);
    const [programs, dictionary] = await Promise.all([deps.summary.readGrid(target.sheet), deps.summary.readGrid(SUMMARY.dictionarySheet)]);
    const fields = fieldsOf(programs, dictionary, target.sheet);
    if (!fields.some((f) => f.id === target.idFieldId)) throw new Error(`В строке ${SUMMARY.headerIdRow} листа «${target.sheet}» нет колонки ${target.idFieldId}: сначала init-target`);
    const file = join(dir, 'fields.json');
    await writeJson(file, fields);
    // справочники эксперта («Вуз», «Уровень») — только у листа программ
    const values: DictionaryValues = target.key === 'programs' ? dictionaryValuesOf(programs, fields) : { fields: {}, combinations: [] };
    await writeJson(join(dir, DICTIONARY_VALUES_FILE), values);
    return { file, fields: fields.length, dictionary: values.fields, target: target.key, sheet: target.sheet, idPrefix: target.idPrefix };
}

// ---------- extract-input ----------

export async function extractInputCommand(
    deps: CommandDeps,
    args: { book: string; sheet: string; batch: string; chunk: number; target?: string },
): Promise<{ dir: string; chunks: number; programs: number; existing: Record<string, string>; target: string }> {
    const source = sourceOf(args.sheet, args.book);
    const dir = batchDir(deps, args.batch);
    await mkdir(dir, { recursive: true });
    const target = await batchTarget(deps, args.batch, args.target);
    const expected = source.target ?? 'programs';
    if (target.key !== expected) throw new Error(`Лист «${source.sheet}» идёт в целевой лист «${TARGETS[expected].sheet}», а пачка ${args.batch} привязана к «${target.sheet}» (header --target ${expected})`);
    const loaded = await deps.loadBook(args.book);
    const manifest = scopedManifest(loaded, source);
    // программы дизайна этого листа уже есть в таблице: слияние их не перезапишет (D7); у листов 1б дизайна нет
    let design: DesignMatchResult = { matches: [], unmatched: [] };
    if (target.key === 'programs') {
        const grid = await deps.summary.readGrid(target.sheet);
        const designs = designProgramsOf(grid).filter((d) => {
            const sheet = designSheetOf(d.org, d.level);
            return sheet !== undefined && sameSheet(sheet, source.sheet);
        });
        design = matchDesignPrograms(designs, manifest.programs, rowCellsOf(loaded));
    }
    const existing = new Map<string, string>(design.matches.map((m) => [m.manifestId, m.programId]));
    const chunks = buildChunkInputs({ loaded, source, manifest, linkOptions: linkOptionsOf(loaded), batch: args.batch, chunkSize: args.chunk, existing, target: target.key });

    for (const n of await chunkNumbers(dir, 'input')) await rm(join(dir, chunkFile(n, 'input')));
    await writeJson(join(dir, 'manifest.json'), { book: args.book, sheet: source.sheet, target: target.key, programs: manifest.programs, skipped: manifest.skipped, skippedSheets: manifest.skippedSheets });
    await writeJson(join(dir, 'design-map.json'), design);
    for (const chunk of chunks) await writeJson(join(dir, chunkFile(chunk.chunk, 'input')), chunk);
    return { dir, chunks: chunks.length, programs: manifest.programs.length, existing: Object.fromEntries(existing), target: target.key };
}

// ---------- validate ----------

interface ProposedField {
    readonly id: string;
}

async function proposedFieldIds(dir: string): Promise<Set<string>> {
    const ids = new Set<string>();
    const files = [
        ...(await chunkNumbers(dir, 'new-fields.proposed')).map((n) => join(dir, chunkFile(n, 'new-fields.proposed'))),
        join(dir, 'new-fields.approved.json'),
    ];
    for (const file of files) {
        const list = await readJsonIfExists<ProposedField[]>(file);
        for (const f of list ?? []) if (f.id) ids.add(f.id);
    }
    return ids;
}

/** Дозаполнение полей уже слитой пачки (`fieldsOnly` workflow): файлы `chunk-NN.supplement.*.json`. */
export const SUPPLEMENT = {
    output: 'supplement.output',
    validated: 'supplement.validated',
    summary: 'validate-supplement.json',
    report: 'merge-supplement.json',
    plan: 'merge-supplement-plan.json',
} as const;

export interface ValidateSummary {
    readonly chunks: number;
    readonly validated: number;
    readonly missingOutputs: number[];
    readonly passed: number;
    readonly rejected: number;
    readonly missingPrograms: string[];
    /** Только для `--supplement`: дозаполняемые поля. */
    readonly fields?: string[];
}

/**
 * Ответ дозаполнения: значения только указанных полей и только у новых программ пачки (программы дизайна, D7,
 * не трогаются). Остальное уходит в отказы с причиной; пропущенными считаются только слитые новые программы.
 */
export function restrictSupplement(
    result: ValidatedChunk,
    input: ChunkInput,
    fields: readonly string[],
    merged?: ReadonlySet<string>,
): ValidatedChunk {
    const allowed = new Set(fields);
    const rejected = [...result.rejected];
    const programs = result.programs.map((p) => {
        const values = p.values.filter((v) => {
            const code = p.existingProgramId ? 'existing-program' : allowed.has(v.fieldId) ? undefined : 'not-supplement-field';
            if (!code) return true;
            const reason = code === 'existing-program' ? `программа дизайна ${p.existingProgramId} не дозаполняется` : `поле ${v.fieldId} не из дозаполняемых: ${fields.join(', ')}`;
            rejected.push({ manifestId: p.manifestId, fieldId: v.fieldId, value: v.value, source: v.source, method: v.method, code, reason });
            return false;
        });
        return { ...p, values, expertReview: values.filter((v) => v.method === 'выведено').map((v) => v.fieldId) };
    });
    const answered = new Set(result.programs.map((p) => p.manifestId));
    const missingPrograms = input.programs
        .filter((p) => !p.existingProgramId && !answered.has(p.manifestId) && (!merged || merged.has(p.manifestId)))
        .map((p) => p.manifestId);
    return {
        ...result,
        programs,
        rejected,
        summary: { ...result.summary, passed: programs.reduce((n, p) => n + p.values.length, 0), rejected: rejected.length, missingPrograms },
    };
}

export async function validateCommand(deps: CommandDeps, args: { batch: string; supplement?: { fields: readonly string[] } }): Promise<ValidateSummary> {
    const dir = batchDir(deps, args.batch);
    const fieldsFile = join(dir, 'fields.json');
    if (!existsSync(fieldsFile)) throw new Error(`Нет ${fieldsFile}: сначала подкоманда header`);
    const fields = await readJson<FieldInfo[]>(fieldsFile);
    const supplement = args.supplement;
    if (supplement) {
        if (supplement.fields.length === 0) throw new Error('--supplement: нужен список полей --fields');
        const unknown = supplement.fields.filter((id) => !fields.some((f) => f.id === id));
        if (unknown.length > 0) throw new Error(`Полей ${unknown.join(', ')} нет в fields.json`);
    }
    const proposed = supplement ? new Set<string>() : await proposedFieldIds(dir);
    const dictionary = (await readJsonIfExists<DictionaryValues>(join(dir, DICTIONARY_VALUES_FILE)))?.fields ?? {};
    const merge = supplement ? await readJsonIfExists<MergeReport>(join(dir, 'merge.json')) : undefined;
    const merged = merge ? new Set(merge.assigned.filter((a) => !a.existing).map((a) => a.manifestId)) : undefined;
    const outputKind = supplement ? SUPPLEMENT.output : 'output';
    const validatedKind = supplement ? SUPPLEMENT.validated : 'validated';
    const inputs = await chunkNumbers(dir, 'input');
    const missingOutputs: number[] = [];
    let passed = 0;
    let rejected = 0;
    const missingPrograms: string[] = [];
    let validated = 0;
    for (const n of inputs) {
        const outputFile = join(dir, chunkFile(n, outputKind));
        if (!existsSync(outputFile)) {
            missingOutputs.push(n);
            continue;
        }
        const input = await readJson<ChunkInput>(join(dir, chunkFile(n, 'input')));
        let result = validateChunk(input, await readJson<ChunkOutput>(outputFile), fields, proposed, dictionary);
        if (supplement) result = restrictSupplement(result, input, supplement.fields, merged);
        await writeJson(join(dir, chunkFile(n, validatedKind)), result);
        validated++;
        passed += result.summary.passed;
        rejected += result.summary.rejected;
        missingPrograms.push(...result.summary.missingPrograms);
    }
    const summary: ValidateSummary = {
        chunks: inputs.length,
        validated,
        missingOutputs,
        passed,
        rejected,
        missingPrograms,
        ...(supplement ? { fields: [...supplement.fields] } : {}),
    };
    await writeJson(join(dir, supplement ? SUPPLEMENT.summary : 'validate.json'), summary);
    return summary;
}

async function validatedChunks(dir: string, kind = 'validated'): Promise<{ inputs: number[]; chunks: ValidatedChunk[] }> {
    const inputs = await chunkNumbers(dir, 'input');
    const chunks: ValidatedChunk[] = [];
    for (const n of await chunkNumbers(dir, kind)) chunks.push(await readJson<ValidatedChunk>(join(dir, chunkFile(n, kind))));
    return { inputs, chunks };
}

// ---------- merge ----------

/** Находка проверки выборки (`review.json`): `ошибка` исключает значение из слияния. */
export interface ReviewFinding {
    readonly manifestId: string;
    readonly fieldId: string;
    readonly verdict: 'ошибка' | 'сомнение' | 'ок';
    readonly comment?: string;
}

export interface MergeAssignment {
    readonly manifestId: string;
    readonly programId: string;
    readonly existing: boolean;
}

export interface MergeReport {
    readonly batch: string;
    readonly dryRun: boolean;
    readonly assigned: MergeAssignment[];
    readonly programs: BatchProgram[];
    readonly skippedUnknownField: { manifestId: string; fieldId: string }[];
    readonly excludedByReview: { manifestId: string; fieldId: string; comment?: string }[];
    readonly missingValidated: number[];
    readonly result: MergeResult;
    readonly plan: { appendRowsAt?: number; newRows: number; originRows: number };
}

/** Находки проверки: `review.json` и `chunk-NN.review.json` (агенты проверки пишут по чанку параллельно). */
async function reviewFindings(dir: string): Promise<ReviewFinding[]> {
    const files = [join(dir, 'review.json'), ...(await chunkNumbers(dir, 'review')).map((n) => join(dir, chunkFile(n, 'review')))];
    const findings: ReviewFinding[] = [];
    for (const file of files) {
        const review = await readJsonIfExists<{ findings?: ReviewFinding[] } | ReviewFinding[]>(file);
        if (review) findings.push(...(Array.isArray(review) ? review : (review.findings ?? [])));
    }
    return findings;
}

function isAlreadyMerged(grid: SheetGrid, batch: string): boolean {
    const column = headerColumns(grid).find((c) => c.id === BATCH_COLUMN)?.index;
    if (column === undefined) return false;
    return grid.rows.slice(SUMMARY.firstDataRow - 1).some((row) => row[column]?.value.trim() === batch);
}

export async function mergeCommand(deps: CommandDeps, args: { batch: string; dryRun: boolean }): Promise<MergeReport> {
    const dir = batchDir(deps, args.batch);
    const { inputs, chunks } = await validatedChunks(dir);
    const have = new Set(chunks.map((c) => c.chunk));
    const missingValidated = inputs.filter((n) => !have.has(n));
    if (!args.dryRun && missingValidated.length > 0) throw new Error(`Нет chunk-NN.validated.json для чанков ${missingValidated.join(', ')}: сначала validate`);

    const target = await batchTarget(deps, args.batch);
    const grid = await deps.summary.readGrid(target.sheet);
    if (isAlreadyMerged(grid, args.batch)) throw new Error(`Пачка ${args.batch} уже слита в лист «${target.sheet}»: повторное слияние запрещено`);
    const columns = new Set(headerColumns(grid).map((c) => c.id));
    const findings = await reviewFindings(dir);
    const errors = new Map(findings.filter((f) => f.verdict === 'ошибка').map((f) => [`${f.manifestId}\u0000${f.fieldId}`, f]));

    const idColumn = headerColumns(grid).find((c) => c.id === target.idFieldId)?.index ?? 0;
    let next = maxProgramNumber(grid, idColumn, SUMMARY.firstDataRow, target.idPrefix);
    const assigned: MergeAssignment[] = [];
    const programs: BatchProgram[] = [];
    const skippedUnknownField: MergeReport['skippedUnknownField'] = [];
    const excludedByReview: MergeReport['excludedByReview'] = [];
    for (const chunk of chunks.sort((a, b) => a.chunk - b.chunk)) {
        for (const p of chunk.programs) {
            if (p.dropReason) continue;
            const values: BatchValue[] = [];
            for (const v of p.values) {
                const finding = errors.get(`${p.manifestId}\u0000${v.fieldId}`);
                if (finding) {
                    excludedByReview.push({ manifestId: p.manifestId, fieldId: v.fieldId, ...(finding.comment ? { comment: finding.comment } : {}) });
                } else if (!columns.has(v.fieldId)) {
                    skippedUnknownField.push({ manifestId: p.manifestId, fieldId: v.fieldId });
                } else {
                    values.push(v);
                }
            }
            if (values.length === 0) continue;
            const id = p.existingProgramId ?? programId(++next, target.idPrefix);
            assigned.push({ manifestId: p.manifestId, programId: id, existing: p.existingProgramId !== undefined });
            programs.push({ programId: id, values });
        }
    }

    const gateway = new RecordingGateway(deps.summary, !args.dryRun);
    const result = await mergeBatch(gateway, programs, {
        programsSheet: target.sheet,
        originSheet: SUMMARY.originSheet,
        batch: args.batch,
        idFieldId: target.idFieldId,
        headerIdRow: SUMMARY.headerIdRow,
    });
    const programWrite = gateway.writes.find((w) => w.op === 'appendRows' && w.sheet === target.sheet);
    const originWrite = gateway.writes.find((w) => w.op === 'appendRows' && w.sheet === SUMMARY.originSheet);
    const originRows = (originWrite?.detail.rows as string[][] | undefined) ?? [];
    const report: MergeReport = {
        batch: args.batch,
        dryRun: args.dryRun,
        assigned,
        programs,
        skippedUnknownField,
        excludedByReview,
        missingValidated,
        result,
        plan: {
            ...(programWrite ? { appendRowsAt: programWrite.detail.startRow as number } : {}),
            newRows: ((programWrite?.detail.rows as unknown[] | undefined) ?? []).length,
            originRows: originRows.length,
        },
    };
    await mkdir(dir, { recursive: true });
    await writeJson(join(dir, args.dryRun ? 'merge-plan.json' : 'merge.json'), report);
    await writeFile(join(dir, args.dryRun ? 'origin-plan.csv' : 'origin.csv'), csv([ORIGIN_HEADER, ...originRows]));
    return report;
}

// ---------- merge --deferred ----------

/** Отложенное значение уже слитой пачки: при слиянии у поля не было колонки (`skippedUnknownField`). */
export interface DeferredEntry {
    readonly manifestId: string;
    readonly programId?: string;
    readonly fieldId: string;
    readonly value?: string;
    readonly cell?: string;
    readonly actual?: string;
}

export interface DeferredReport {
    readonly batch: string;
    readonly dryRun: boolean;
    /** Сколько значений-кандидатов: отложенных слиянием (`--deferred`) или прошедших дозаполнение (`--supplement`). */
    readonly deferred: number;
    /** Записаны в пустые ячейки строк пачки. */
    readonly written: DeferredEntry[];
    /** Ячейка уже содержит это значение (повторный запуск): не пишется, строка «Происхождения» — если её нет. */
    readonly alreadyWritten: DeferredEntry[];
    /** Колонки у поля по-прежнему нет (поле не утверждено): не пишется. */
    readonly noColumn: DeferredEntry[];
    readonly noColumnByField: Record<string, number>;
    /** Программа уже была в таблице до пачки (D7): ячейка не трогается, значение идёт в «Происхождение» с пометкой. */
    readonly existingProgram: DeferredEntry[];
    /** Ячейка занята другим значением: не перезаписывается. */
    readonly nonEmpty: DeferredEntry[];
    /** Строка программы не найдена по ID в колонке A или значения нет в validated. */
    readonly notFound: DeferredEntry[];
    readonly originRows: number;
    /** Значения, которые после записи должны быть в таблице (для reconcile). */
    readonly values: { programId: string; value: BatchValue }[];
}

/** Значение-кандидат на дозапись в строку уже слитой программы. */
interface FillCandidate {
    readonly manifestId: string;
    readonly fieldId: string;
    readonly value?: BatchValue;
}

/**
 * Дозапись отложенных значений уже слитой пачки (D7, D8): только поля, у которых теперь есть колонка, только
 * в пустые ячейки строк программ пачки (строка ищется по ID программы в колонке ID, не по номеру), плюс строки
 * «Происхождения». Повторный запуск ничего не дублирует.
 */
export async function mergeDeferredCommand(deps: CommandDeps, args: { batch: string; dryRun: boolean }): Promise<DeferredReport> {
    const dir = batchDir(deps, args.batch);
    const merge = await readJsonIfExists<MergeReport>(join(dir, 'merge.json'));
    if (!merge) throw new Error(`Нет ${join(dir, 'merge.json')}: пачка ещё не слита (merge без --dry-run)`);
    const { chunks } = await validatedChunks(dir);
    const valueOf = new Map<string, BatchValue>();
    for (const chunk of chunks) for (const p of chunk.programs) for (const v of p.values) valueOf.set(`${p.manifestId}\u0000${v.fieldId}`, v);
    const candidates = merge.skippedUnknownField.map((s) => ({ ...s, value: valueOf.get(`${s.manifestId}\u0000${s.fieldId}`) }));
    const report = await fillEmptyCells(deps, args.batch, args.dryRun, merge, candidates, { existingToOrigin: true });
    await writeJson(join(dir, args.dryRun ? 'merge-deferred-plan.json' : 'merge-deferred.json'), report.report);
    await writeFile(join(dir, args.dryRun ? 'origin-deferred-plan.csv' : 'origin-deferred.csv'), csv([ORIGIN_HEADER, ...report.originRows]));
    return report.report;
}

/**
 * Дозаполнение полей уже слитой пачки (`fieldsOnly` workflow, например «Вуз» и «Уровень»): значения из
 * `chunk-NN.supplement.validated.json` пишутся только в пустые ячейки новых программ пачки, с «Происхождением».
 * Программы дизайна (D7) не трогаются вовсе; занятые ячейки не перезаписываются; повторный запуск не дублирует.
 */
export async function mergeSupplementCommand(deps: CommandDeps, args: { batch: string; dryRun: boolean }): Promise<DeferredReport> {
    const dir = batchDir(deps, args.batch);
    const merge = await readJsonIfExists<MergeReport>(join(dir, 'merge.json'));
    if (!merge) throw new Error(`Нет ${join(dir, 'merge.json')}: пачка ещё не слита (merge без --dry-run)`);
    const { inputs, chunks } = await validatedChunks(dir, SUPPLEMENT.validated);
    const have = new Set(chunks.map((c) => c.chunk));
    const missing = inputs.filter((n) => !have.has(n));
    if (missing.length > 0) throw new Error(`Нет chunk-NN.${SUPPLEMENT.validated}.json для чанков ${missing.join(', ')}: сначала validate --supplement`);
    const candidates: FillCandidate[] = [];
    for (const chunk of chunks.sort((x, y) => x.chunk - y.chunk)) {
        for (const p of chunk.programs) for (const v of p.values) candidates.push({ manifestId: p.manifestId, fieldId: v.fieldId, value: v });
    }
    const report = await fillEmptyCells(deps, args.batch, args.dryRun, merge, candidates, { existingToOrigin: false });
    await writeJson(join(dir, args.dryRun ? SUPPLEMENT.plan : SUPPLEMENT.report), report.report);
    await writeFile(join(dir, args.dryRun ? 'origin-supplement-plan.csv' : 'origin-supplement.csv'), csv([ORIGIN_HEADER, ...report.originRows]));
    return report.report;
}

async function fillEmptyCells(
    deps: CommandDeps,
    batch: string,
    dryRun: boolean,
    merge: MergeReport,
    candidates: readonly FillCandidate[],
    options: { existingToOrigin: boolean },
): Promise<{ report: DeferredReport; originRows: string[][] }> {
    const assigned = new Map(merge.assigned.map((a) => [a.manifestId, a]));

    const target = await batchTarget(deps, batch);
    const grid = await deps.summary.readGrid(target.sheet);
    const columns = new Map(headerColumns(grid).filter((c) => c.id !== '').map((c) => [c.id, c.index]));
    const idColumn = columns.get(target.idFieldId);
    if (idColumn === undefined) throw new Error(`В строке ${SUMMARY.headerIdRow} нет колонки ${target.idFieldId}`);
    const rowOf = new Map<string, number>();
    for (let r = SUMMARY.firstDataRow - 1; r < grid.rows.length; r++) {
        const id = grid.rows[r][idColumn]?.value.trim();
        if (!id) continue;
        if (rowOf.has(id)) throw new Error(`ID ${id} встречается в листе программ дважды: запись остановлена`);
        rowOf.set(id, r + 1);
    }

    const origin = await deps.summary.readGrid(SUMMARY.originSheet);
    const originKeys = new Set(origin.rows.map((r) => `${r[0]?.value.trim()}\u0000${r[1]?.value.trim()}\u0000${r[6]?.value.trim()}`));

    const written: DeferredEntry[] = [];
    const alreadyWritten: DeferredEntry[] = [];
    const noColumn: DeferredEntry[] = [];
    const existingProgram: DeferredEntry[] = [];
    const nonEmpty: DeferredEntry[] = [];
    const notFound: DeferredEntry[] = [];
    const cells: CellWrite[] = [];
    const originRows: string[][] = [];
    const values: DeferredReport['values'] = [];
    const addOrigin = (programId: string, v: BatchValue, note: string): void => {
        const key = `${programId}\u0000${v.fieldId}\u0000${batch}`;
        if (originKeys.has(key)) return;
        originKeys.add(key);
        originRows.push(originRow(programId, v, batch, note));
    };

    for (const candidate of candidates) {
        const base = { manifestId: candidate.manifestId, fieldId: candidate.fieldId };
        const column = columns.get(candidate.fieldId);
        if (column === undefined) {
            noColumn.push(base);
            continue;
        }
        const v = candidate.value;
        const assignment = assigned.get(candidate.manifestId);
        const row = assignment ? rowOf.get(assignment.programId) : undefined;
        if (!v || !assignment || row === undefined) {
            notFound.push({ ...base, ...(assignment ? { programId: assignment.programId } : {}) });
            continue;
        }
        const cell = `${columnLetter(column)}${row}`;
        const actual = grid.rows[row - 1]?.[column]?.value ?? '';
        const entry = { ...base, programId: assignment.programId, value: v.value, cell };
        if (assignment.existing) {
            existingProgram.push({ ...entry, actual });
            if (options.existingToOrigin) addOrigin(assignment.programId, v, actual === v.value ? (v.note ?? '') : DIVERGES_NOTE);
        } else if (actual === v.value) {
            alreadyWritten.push(entry);
            values.push({ programId: assignment.programId, value: v });
            addOrigin(assignment.programId, v, v.note ?? '');
        } else if (actual.trim() !== '') {
            nonEmpty.push({ ...entry, actual });
        } else {
            written.push(entry);
            values.push({ programId: assignment.programId, value: v });
            cells.push({ row, column, value: v.value, ...(v.hyperlink ? { hyperlink: v.hyperlink } : {}) });
            addOrigin(assignment.programId, v, v.note ?? '');
        }
    }

    const gateway = new RecordingGateway(deps.summary, !dryRun);
    if (cells.length > 0) {
        // проверка ревизии прямо перед записью: ячейки адресуются по строкам, найденным при чтении
        const fresh = await deps.summary.readGrid(target.sheet);
        if (revisionOf(fresh) !== revisionOf(grid)) throw new RevisionConflictError(target.sheet);
        await gateway.writeCells(target.sheet, cells);
    }
    if (originRows.length > 0) await gateway.appendRows(SUMMARY.originSheet, lastFilledRow(origin) + 1, originRows);

    const noColumnByField: Record<string, number> = {};
    for (const e of noColumn) noColumnByField[e.fieldId] = (noColumnByField[e.fieldId] ?? 0) + 1;
    const report: DeferredReport = {
        batch,
        dryRun,
        deferred: candidates.length,
        written,
        alreadyWritten,
        noColumn,
        noColumnByField,
        existingProgram,
        nonEmpty,
        notFound,
        originRows: originRows.length,
        values,
    };
    return { report, originRows };
}

// ---------- fix ----------

/**
 * Точечное исправление ячейки строки программы по проверке (явный список). `expect` задан — ячейка должна
 * содержать ровно его (так перезаписываются непустые ячейки); не задан — пишется только в пустую ячейку.
 * `value: ''` очищает ячейку.
 */
export interface FixEntry extends BatchValue {
    readonly programId: string;
    readonly expect?: string;
}

export interface FixResultEntry {
    readonly programId: string;
    readonly fieldId: string;
    readonly value: string;
    readonly cell?: string;
    readonly actual?: string;
    readonly expect?: string;
}

export interface FixReport {
    readonly batch: string;
    readonly label: string;
    readonly dryRun: boolean;
    readonly fixes: number;
    readonly written: FixResultEntry[];
    /** Ячейка уже содержит значение (повторный запуск): не пишется. */
    readonly alreadyWritten: FixResultEntry[];
    /** Без `expect`: ячейка занята другим значением — не перезаписывается. */
    readonly nonEmpty: FixResultEntry[];
    /** С `expect`: в ячейке не то, что ожидалось — запись всей правки остановлена (без --dry-run). */
    readonly unexpected: FixResultEntry[];
    readonly notFound: FixResultEntry[];
    readonly noColumn: FixResultEntry[];
    readonly originRows: number;
    /** Значения, которые после записи должны быть в таблице (reconcile учитывает их поверх слияния). */
    readonly values: { programId: string; value: BatchValue }[];
}

/** Отчёт применённой правки: `fix-<метка>.json`; план — `fix-<метка>.plan.json`. */
export const fixReportFile = (label: string, dryRun: boolean): string => `fix-${label}${dryRun ? '.plan' : ''}.json`;

function fixesOf(data: unknown): FixEntry[] {
    const list = Array.isArray(data) ? data : (data as { fixes?: unknown } | undefined)?.fixes;
    if (!Array.isArray(list) || list.length === 0) throw new Error('Файл правок: ожидается непустой массив или { fixes: [...] }');
    return list.map((raw: unknown, i) => {
        const f = raw as Partial<FixEntry>;
        for (const key of ['programId', 'fieldId', 'value', 'source', 'method', 'note'] as const) {
            if (typeof f[key] !== 'string') throw new Error(`Правка #${i + 1}: нет строкового поля ${key}`);
        }
        if (f.expect !== undefined && typeof f.expect !== 'string') throw new Error(`Правка #${i + 1}: expect должен быть строкой`);
        return f as FixEntry;
    });
}

export async function fixCommand(deps: CommandDeps, args: { batch: string; file: string; dryRun: boolean }): Promise<FixReport> {
    const dir = batchDir(deps, args.batch);
    const label = basename(args.file).replace(/\.json$/i, '');
    if (!/^[\w.-]+$/.test(label)) throw new Error(`Недопустимое имя файла правок: «${label}»`);
    const fixes = fixesOf(await readJson<unknown>(args.file));
    const seen = new Set<string>();
    for (const f of fixes) {
        const key = `${f.programId}\u0000${f.fieldId}`;
        if (seen.has(key)) throw new Error(`Правка ${f.programId} ${f.fieldId} встречается дважды`);
        seen.add(key);
    }

    const target = await batchTarget(deps, args.batch);
    const grid = await deps.summary.readGrid(target.sheet);
    const columns = new Map(headerColumns(grid).filter((c) => c.id !== '').map((c) => [c.id, c.index]));
    const idColumn = columns.get(target.idFieldId);
    if (idColumn === undefined) throw new Error(`В строке ${SUMMARY.headerIdRow} нет колонки ${target.idFieldId}`);
    const rowOf = new Map<string, number>();
    for (let r = SUMMARY.firstDataRow - 1; r < grid.rows.length; r++) {
        const id = grid.rows[r][idColumn]?.value.trim();
        if (!id) continue;
        if (rowOf.has(id)) throw new Error(`ID ${id} встречается в листе «${target.sheet}» дважды: запись остановлена`);
        rowOf.set(id, r + 1);
    }
    const origin = await deps.summary.readGrid(SUMMARY.originSheet);
    const originKeys = new Set(origin.rows.map((r) => r.slice(0, 7).map((c) => c?.value ?? '').join('\u0000')));

    const written: FixResultEntry[] = [];
    const alreadyWritten: FixResultEntry[] = [];
    const nonEmpty: FixResultEntry[] = [];
    const unexpected: FixResultEntry[] = [];
    const notFound: FixResultEntry[] = [];
    const noColumn: FixResultEntry[] = [];
    const cells: CellWrite[] = [];
    const originRows: string[][] = [];
    const values: FixReport['values'] = [];
    for (const f of fixes) {
        const { programId, expect, ...v } = f;
        const base = { programId, fieldId: f.fieldId, value: f.value };
        const column = columns.get(f.fieldId);
        if (column === undefined) {
            noColumn.push(base);
            continue;
        }
        const row = rowOf.get(programId);
        if (row === undefined) {
            notFound.push(base);
            continue;
        }
        const actual = grid.rows[row - 1]?.[column]?.value ?? '';
        const entry = { ...base, cell: `${columnLetter(column)}${row}`, actual, ...(expect === undefined ? {} : { expect }) };
        const accept = (): void => {
            values.push({ programId, value: v });
            const line = originRow(programId, v, args.batch, f.note ?? '');
            const key = line.join('\u0000');
            if (originKeys.has(key)) return;
            originKeys.add(key);
            originRows.push(line);
        };
        if (actual === f.value) {
            alreadyWritten.push(entry);
            accept();
        } else if (expect !== undefined && actual !== expect) {
            unexpected.push(entry);
        } else if (expect === undefined && actual.trim() !== '') {
            nonEmpty.push(entry);
        } else {
            written.push(entry);
            cells.push({ row, column, value: f.value, ...(f.hyperlink ? { hyperlink: f.hyperlink } : {}) });
            accept();
        }
    }
    if (!args.dryRun && unexpected.length > 0) {
        throw new Error(`Старые значения не совпали, правка не записана:\n${unexpected.map((e) => `${e.cell} ${e.fieldId}: «${(e.actual ?? '').slice(0, 60)}»`).join('\n')}`);
    }

    const gateway = new RecordingGateway(deps.summary, !args.dryRun);
    if (cells.length > 0) {
        const fresh = await deps.summary.readGrid(target.sheet);
        if (revisionOf(fresh) !== revisionOf(grid)) throw new RevisionConflictError(target.sheet);
        await gateway.writeCells(target.sheet, cells);
    }
    if (originRows.length > 0) await gateway.appendRows(SUMMARY.originSheet, lastFilledRow(origin) + 1, originRows);

    const report: FixReport = { batch: args.batch, label, dryRun: args.dryRun, fixes: fixes.length, written, alreadyWritten, nonEmpty, unexpected, notFound, noColumn, originRows: originRows.length, values };
    await mkdir(dir, { recursive: true });
    await writeJson(join(dir, fixReportFile(label, args.dryRun)), report);
    await writeFile(join(dir, `origin-fix-${label}${args.dryRun ? '-plan' : ''}.csv`), csv([ORIGIN_HEADER, ...originRows]));
    return report;
}

/** Применённые правки пачки (`fix-*.json`, без планов) по имени файла. */
async function appliedFixes(dir: string): Promise<FixReport[]> {
    if (!existsSync(dir)) return [];
    const names = (await readdir(dir)).filter((n) => /^fix-[\w.-]+\.json$/.test(n) && !n.endsWith('.plan.json')).sort();
    return Promise.all(names.map((n) => readJson<FixReport>(join(dir, n))));
}

// ---------- coverage ----------

export async function coverageCommand(deps: CommandDeps, args: { batch: string }): Promise<CoverageReport & { rejected: number }> {
    const dir = batchDir(deps, args.batch);
    const manifestFile = join(dir, 'manifest.json');
    if (!existsSync(manifestFile)) throw new Error(`Нет ${manifestFile}: сначала extract-input`);
    const manifest = await readJson<{ programs: ManifestProgram[] }>(manifestFile);
    const { chunks } = await validatedChunks(dir);
    const merge = await readJsonIfExists<MergeReport>(join(dir, 'merge.json'));
    const idOf = new Map((merge?.assigned ?? []).map((a) => [a.manifestId, a.programId]));
    const entries: BatchEntry[] = [];
    for (const chunk of chunks) {
        for (const p of chunk.programs) {
            if (p.dropReason) entries.push({ manifestId: p.manifestId, dropReason: p.dropReason });
            else if (p.values.length > 0) entries.push({ manifestId: p.manifestId, programId: idOf.get(p.manifestId) ?? p.existingProgramId ?? '(не слито)' });
        }
    }
    const report = buildCoverageReport(manifest.programs, entries);
    const rejected = chunks.reduce((n, c) => n + c.rejected.length, 0);
    await writeJson(join(dir, 'coverage.json'), { ...report, rejected });
    const lines = [
        `# Покрытие пачки ${args.batch}`,
        '',
        `- Строк в манифесте: ${manifest.programs.length}`,
        `- Перенесено: ${report.transferred.length}`,
        `- Отброшено с причиной: ${report.dropped.length}`,
        `- Не разобрано: ${report.unparsed.length}`,
        `- Неизвестных строк: ${report.unknown.length}, повторов: ${report.duplicates.length}`,
        `- Отказов валидатора (значений): ${rejected}`,
        `- **Расхождение: ${report.discrepancy}**`,
        '',
        ...(report.dropped.length ? ['## Отброшено', '', ...report.dropped.map((d) => `- ${d.manifestId}: ${d.reason}`), ''] : []),
        ...(report.unparsed.length ? ['## Не разобрано', '', ...report.unparsed.map((u) => `- ${u.id}: ${u.title}`), ''] : []),
    ];
    await writeFile(join(dir, 'coverage.md'), `${lines.join('\n')}\n`);
    return { ...report, rejected };
}

// ---------- add-fields ----------

export async function addFieldsCommand(
    deps: CommandDeps,
    args: { batch: string; dryRun: boolean },
): Promise<{ added: { id: string; column: string }[]; reused: string[]; writes: Write[] }> {
    const dir = batchDir(deps, args.batch);
    const approved = (await readJsonIfExists<DictionaryField[]>(join(dir, 'new-fields.approved.json'))) ?? [];
    return insertDictionaryFields(deps, approved, args.dryRun, await batchTarget(deps, args.batch));
}

/** Лист без указанных колонок (0-based): для разбора шапки без колонок-заготовок. */
function withoutColumns(grid: SheetGrid, drop: readonly number[]): SheetGrid {
    const skip = new Set(drop);
    return { rows: grid.rows.map((row) => row.filter((_, c) => !skip.has(c))) };
}

/**
 * Колонки-заготовки: пустой ID в строке ID внутри шапки. Их оставляет прерванный `add-fields` (колонки уже вставлены,
 * шапка не записана). Колонка с пустым ID, но с непустыми ячейками — ошибка: это не заготовка.
 */
export function placeholderColumns(grid: SheetGrid, columns: readonly HeaderColumn[]): number[] {
    const empty = columns.filter((c) => c.id === '').map((c) => c.index);
    for (const c of empty) {
        // строка-подпись схемы B ведётся руками и данными колонки не считается
        const r = grid.rows.findIndex((row, i) => i + 1 !== SHEET_ROWS.entityRow && (row[c]?.value ?? '').trim() !== '');
        if (r !== -1) throw new Error(`Колонка ${columnLetter(c)} без ID поля, но с данными (${columnLetter(c)}${r + 1}): запись остановлена`);
    }
    return empty;
}

/**
 * Вставка полей (D2): колонки в конец своей группы, четыре строки шапки, строки словаря и пересчёт букв колонок в словаре.
 * Если прошлый запуск успел вставить колонки, но не записал шапку, и пустые колонки стоят ровно там, куда встали бы
 * новые поля, — колонки повторно не вставляются, дописывается только шапка и словарь.
 */
async function insertDictionaryFields(
    deps: CommandDeps,
    fields: readonly DictionaryField[],
    dryRun: boolean,
    target: Target = TARGETS.programs,
): Promise<{ added: { id: string; column: string }[]; reused: string[]; writes: Write[] }> {
    const sheet = target.sheet;
    const live = await deps.summary.readGrid(sheet);
    const placeholders = placeholderColumns(live, headerColumns(live));
    const grid = withoutColumns(live, placeholders);
    const columns = headerColumns(grid);
    const fresh = fields.filter((f, i) => !columns.some((c) => c.id === f.id) && fields.findIndex((x) => x.id === f.id) === i);
    const gateway = new RecordingGateway(deps.summary, !dryRun);
    if (fresh.length === 0) {
        if (placeholders.length > 0) throw new Error(`Пустые колонки ${placeholders.map(columnLetter).join(', ')} без новых полей: запись остановлена`);
        return { added: [], reused: [], writes: [] };
    }
    for (const f of fresh) {
        if (!/^[a-z][\w.]*$/.test(f.id) || !f.group || !f.title) throw new Error(`Поле без ID/группы/заголовка: ${JSON.stringify(f)}`);
    }
    assertHeaderReproducible(grid, columns);
    const { layout, dictionary } = layoutOf(columns);
    let finalLayout: LayoutColumn[];
    if (placeholders.length > 0) {
        finalLayout = insertFields(layout, fresh);
        const planned = fresh.map((f) => finalLayout.findIndex((c) => c.id === f.id)).sort((a, b) => a - b);
        if (planned.join() !== placeholders.join()) {
            throw new Error(
                `Пустые колонки ${placeholders.map(columnLetter).join(', ')} не совпадают с планом вставки ${planned.map(columnLetter).join(', ')}: запись остановлена`,
            );
        }
        await gateway.writeHeader(sheet, buildHeader(finalLayout, [...dictionary, ...fresh]));
    } else if (dryRun) {
        // план без записи: те же вставки, что сделал бы applyFieldInsertion
        let current = [...layout];
        for (const f of fresh) {
            const nextLayout = insertFields(current, [f]);
            await gateway.insertColumns(sheet, nextLayout.findIndex((c) => c.id === f.id), 1);
            current = nextLayout;
        }
        await gateway.writeHeader(sheet, buildHeader(current, [...dictionary, ...fresh]));
        finalLayout = current;
    } else {
        finalLayout = await applyFieldInsertion(gateway, sheet, layout, fresh, dictionary);
    }
    const letterOf = new Map(finalLayout.map((c, i) => [c.id, columnLetter(i)]));

    const dict = await deps.summary.readGrid(SUMMARY.dictionarySheet);
    // строки словаря своего целевого листа (D12): у разных листов могут быть одинаковые ID полей
    const own = (r: readonly { value: string }[]): boolean => isDictionaryRowOf(r.map((c) => c.value), sheet);
    const known = new Set(dict.rows.slice(1).filter(own).map((r) => r[0]?.value.trim() ?? ''));
    const targetSheet = target.key === 'programs' ? '' : sheet;
    const newRows = fresh.filter((f) => !known.has(f.id)).map((f) => dictionaryRow(f, letterOf.get(f.id) ?? '', '', targetSheet));
    const last = lastFilledRow(dict);
    // буквы колонок существующих строк словаря сдвигаются вместе со вставкой (только строки своего листа)
    const letters = dict.rows.slice(1, last).map((r) => [(own(r) ? letterOf.get(r[0]?.value.trim() ?? '') : undefined) ?? r[1]?.value ?? '']);
    if (letters.some((l, i) => l[0] !== (dict.rows[i + 1]?.[1]?.value ?? ''))) await gateway.writeRange(SUMMARY.dictionarySheet, 2, 1, letters);
    if (newRows.length > 0) await gateway.appendRows(SUMMARY.dictionarySheet, last + 1, newRows);
    return { added: fresh.map((f) => ({ id: f.id, column: letterOf.get(f.id) ?? '' })), reused: placeholders.map(columnLetter), writes: gateway.writes };
}

// ---------- service-columns (задача 3.2) ----------

export async function serviceColumnsCommand(
    deps: CommandDeps,
    args: { dryRun: boolean },
): Promise<{ added: { id: string; column: string }[]; designRows: number; writes: Write[] }> {
    const inserted = await insertDictionaryFields(deps, SERVICE_FIELDS, args.dryRun);
    const gateway = new RecordingGateway(deps.summary, !args.dryRun);
    const grid = await deps.summary.readGrid(SUMMARY.programsSheet);
    let columns = headerColumns(grid);
    if (args.dryRun && inserted.added.length > 0) {
        // в dry-run колонок ещё нет: считаем по плану
        columns = [...columns, ...inserted.added.map((a) => ({ index: columnIndex(a.column), column: a.column, id: a.id, group: '', subgroup: '', title: '' }))];
    }
    const batchColumn = columns.find((c) => c.id === BATCH_COLUMN)?.index;
    const statusColumn = columns.find((c) => c.id === STATUS_COLUMN)?.index;
    if (batchColumn === undefined || statusColumn === undefined || statusColumn !== batchColumn + 1) {
        throw new Error('Служебные колонки должны идти подряд: «Пачка», затем «Статус проверки»');
    }
    let designRows = 0;
    let start: number | undefined;
    let block: string[][] = [];
    const flush = async (): Promise<void> => {
        if (start !== undefined && block.length > 0) await gateway.writeRange(SUMMARY.programsSheet, start, batchColumn, block);
        start = undefined;
        block = [];
    };
    for (let r = SUMMARY.firstDataRow - 1; r < grid.rows.length; r++) {
        const row = grid.rows[r];
        const isProgram = /^ПРГ-\d+$/.test(row[0]?.value.trim() ?? '');
        const empty = (row[batchColumn]?.value ?? '') === '' && (row[statusColumn]?.value ?? '') === '';
        if (isProgram && empty) {
            start ??= r + 1;
            block.push([DESIGN_BATCH, STATUS_REVIEWED]);
            designRows++;
        } else {
            await flush();
        }
    }
    await flush();
    return { added: inserted.added, designRows, writes: [...inserted.writes, ...gateway.writes] };
}

// ---------- reconcile ----------

export async function reconcileCommand(deps: CommandDeps, args: { batch: string }): Promise<ReconcileReport> {
    const dir = batchDir(deps, args.batch);
    const merge = await readJsonIfExists<MergeReport>(join(dir, 'merge.json'));
    if (!merge) throw new Error(`Нет ${join(dir, 'merge.json')}: сначала merge (без --dry-run)`);
    // дозаписанные отложенные значения (`merge --deferred`) сверяются вместе со значениями слияния
    // и дозаполненные (`merge --supplement`)
    const deferred = await readJsonIfExists<DeferredReport>(join(dir, 'merge-deferred.json'));
    const supplement = await readJsonIfExists<DeferredReport>(join(dir, SUPPLEMENT.report));
    const extra = new Map<string, BatchValue[]>();
    for (const d of [...(deferred?.values ?? []), ...(supplement?.values ?? [])]) extra.set(d.programId, [...(extra.get(d.programId) ?? []), d.value]);
    // правки (`fix`) заменяют значение поля; у программ дизайна (D7) сверяются только они
    const fixed = new Map<string, Map<string, BatchValue>>();
    for (const fix of await appliedFixes(dir)) {
        for (const f of fix.values) fixed.set(f.programId, (fixed.get(f.programId) ?? new Map()).set(f.value.fieldId, f.value));
    }
    const existing = new Set(merge.assigned.filter((a) => a.existing).map((a) => a.programId));
    const withFixes = (programId: string, values: readonly BatchValue[]): BatchValue[] => {
        const own = fixed.get(programId);
        if (!own) return [...values];
        return [...values.filter((v) => !own.has(v.fieldId)), ...own.values()];
    };
    const programs = merge.programs.map((p) => ({ programId: p.programId, values: withFixes(p.programId, existing.has(p.programId) ? [] : [...p.values, ...(extra.get(p.programId) ?? [])]) }));
    for (const programId of fixed.keys()) if (!programs.some((p) => p.programId === programId)) programs.push({ programId, values: withFixes(programId, []) });
    const target = await batchTarget(deps, args.batch);
    const grid = await deps.summary.readGrid(target.sheet);
    const report = reconcile(
        grid,
        programs.filter((p) => p.values.length > 0 || !existing.has(p.programId)),
        { idFieldId: target.idFieldId, headerIdRow: SUMMARY.headerIdRow },
    );
    await writeJson(join(dir, 'reconcile.json'), report);
    return report;
}

// ---------- provenance-design (пачка 0) ----------

export interface ProvenanceReport {
    readonly batch: string;
    readonly dryRun: boolean;
    readonly matches: DesignMatchResult;
    readonly summary: ReturnType<typeof summarizeProvenance>;
    readonly entries: ProvenanceEntry[];
    readonly originRows: number;
}

export async function provenanceDesignCommand(deps: CommandDeps, args: { batch: string; dryRun: boolean; book?: string }): Promise<ProvenanceReport> {
    const [loaded, programs, dictionary] = await Promise.all([
        deps.loadBook(args.book ?? 'cp'),
        deps.summary.readGrid(SUMMARY.programsSheet),
        deps.summary.readGrid(SUMMARY.dictionarySheet),
    ]);
    const designs = designProgramsOf(programs);
    const { manifest, result } = designMatchesOf(loaded, programs);
    const rowCells = rowCellsOf(loaded);
    const facultyHeader = (sheet: string, row: number): { ref: string; text: string } | undefined => {
        const header = manifest.skipped.filter((s) => sameSheet(s.sheet, sheet) && s.kind === 'faculty-header' && s.row < row).at(-1);
        if (!header) return undefined;
        const cells = rowCells(sheet, header.row);
        const c = cells.findIndex((cell) => cell.trim() !== '');
        return c === -1 ? undefined : { ref: cellRef(loaded.book.id, header.sheet, `${columnLetter(c)}${header.row}`), text: cells[c].replace(/\s+/g, ' ').trim() };
    };
    const columnHeader = (sheet: string, column: number): { ref: string; text: string }[] =>
        headerRowsOf(sheet)
            .map((r) => ({ ref: cellRef(loaded.book.id, sheet, `${columnLetter(column)}${r}`), text: (rowCells(sheet, r)[column] ?? '').replace(/\s+/g, ' ').trim() }))
            .filter((h) => h.text !== '');
    const entries = designProvenance({ bookId: loaded.book.id, designs, matches: result.matches, fields: fieldsOf(programs, dictionary), rowCells, facultyHeader, columnHeader });
    const rows = entries.map((e) => provenanceOriginRow(e, args.batch));

    if (!args.dryRun && rows.length > 0) {
        const origin = await deps.summary.readGrid(SUMMARY.originSheet);
        if (origin.rows.some((r) => r[6]?.value.trim() === args.batch)) throw new Error(`В «Происхождении» уже есть строки пачки ${args.batch}: повторная запись запрещена`);
        await deps.summary.appendRows(SUMMARY.originSheet, lastFilledRow(origin) + 1, rows);
    }

    const summary = summarizeProvenance(entries);
    const report: ProvenanceReport = { batch: args.batch, dryRun: args.dryRun, matches: result, summary, entries, originRows: rows.length };
    const dir = batchDir(deps, args.batch);
    await mkdir(dir, { recursive: true });
    await writeJson(join(dir, args.dryRun ? 'provenance-design-plan.json' : 'provenance-design.json'), report);
    await writeFile(join(dir, args.dryRun ? 'origin-plan.csv' : 'origin.csv'), csv([ORIGIN_HEADER, ...rows]));
    const fieldLines = Object.entries(summary.byField)
        .sort((a, b) => b[1]['не найдено'] + b[1].расходится - (a[1]['не найдено'] + a[1].расходится))
        .map(([field, s]) => `| ${field} | ${s.подтверждено} | ${s.расходится} | ${s['не найдено']} |`);
    const md = [
        `# Происхождение дизайна (пачка ${args.batch})${args.dryRun ? ' — план' : ''}`,
        '',
        `- Программ дизайна: ${designs.length}, сопоставлено со строками прайса: ${result.matches.length}`,
        ...result.unmatched.map((u) => `  - не сопоставлено: ${u.programId} — ${u.reason}`),
        `- Значений: ${entries.length}`,
        `- Подтверждено: ${summary.confirmed}`,
        `- Расходится с источником: ${summary.diverges}`,
        `- Без источника: ${summary.notFound}`,
        '',
        '| Поле | Подтверждено | Расходится | Без источника |',
        '|---|---|---|---|',
        ...fieldLines,
    ];
    await writeFile(join(dir, args.dryRun ? 'provenance-design-plan.md' : 'provenance-design.md'), `${md.join('\n')}\n`);
    return report;
}

// ---------- init-target (D12) ----------

export interface InitTargetReport {
    readonly target: string;
    readonly sheet: string;
    readonly dryRun: boolean;
    /** Лист создан (или будет создан в --dry-run). */
    readonly created: boolean;
    /** Шапка записана (лист был пуст). */
    readonly headerWritten: boolean;
    readonly fields: string[];
    readonly dictionaryRows: number;
    readonly writes: Write[];
}

/**
 * Целевой лист второго прогона (D12): лист с начальной шапкой (паспорт записи, строки шапки под строкой-подписью) и строки словаря
 * с колонкой «Целевой лист». Уже заполненную шапку не трогает (повторный запуск ничего не пишет); остальные
 * поля добавляет `add-fields` (D2). Лист программ и «Лист2» не трогаются.
 */
export async function initTargetCommand(deps: CommandDeps, args: { target: string; dryRun: boolean }): Promise<InitTargetReport> {
    const target = TARGETS[args.target as keyof typeof TARGETS];
    if (!target || target.key === 'programs') throw new Error('init-target: --target courses | reference');
    if (!deps.sheets) throw new Error('init-target: не задан доступ к листам таблицы');
    const gateway = new RecordingGateway(deps.summary, !args.dryRun);
    const exists = (await deps.sheets.sheetState(target.sheet)) !== undefined;
    if (!exists && !args.dryRun) await deps.sheets.addSheet(target.sheet);
    const fields = target.initialFields;
    const layout = fields.map((f) => ({ id: f.id, group: f.group }));
    let headerWritten = false;
    const grid: SheetGrid = exists ? await deps.summary.readGrid(target.sheet) : { rows: [] };
    if (grid.rows.some((row) => row.some((c) => c.value.trim() !== ''))) {
        const ids = headerColumns(grid).map((c) => c.id);
        if (!ids.includes(target.idFieldId)) throw new Error(`Лист «${target.sheet}» не пуст, но в строке ${SUMMARY.headerIdRow} нет ${target.idFieldId}: запись остановлена`);
    } else {
        await gateway.writeHeader(target.sheet, buildHeader(layout, fields));
        headerWritten = true;
    }

    const dict = await deps.summary.readGrid(SUMMARY.dictionarySheet);
    if ((dict.rows[0]?.[DICTIONARY_TARGET_COLUMN]?.value ?? '').trim() === '') {
        await gateway.writeRange(SUMMARY.dictionarySheet, 1, DICTIONARY_TARGET_COLUMN, [['Целевой лист']]);
    }
    const known = new Set(dict.rows.slice(1).filter((r) => isDictionaryRowOf(r.map((c) => c.value), target.sheet)).map((r) => r[0]?.value.trim() ?? ''));
    const rows = fields.filter((f) => !known.has(f.id)).map((f) => dictionaryRow(f, columnLetter(layout.findIndex((c) => c.id === f.id)), '', target.sheet));
    if (rows.length > 0) await gateway.appendRows(SUMMARY.dictionarySheet, lastFilledRow(dict) + 1, rows);
    return {
        target: target.key,
        sheet: target.sheet,
        dryRun: args.dryRun,
        created: !exists,
        headerWritten,
        fields: fields.map((f) => f.id),
        dictionaryRows: rows.length,
        writes: gateway.writes,
    };
}
