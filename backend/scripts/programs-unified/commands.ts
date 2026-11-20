/**
 * Подкоманды CLI пачек заполнения сводной таблицы (D6–D8). Все шаги детерминированные, без LLM: агенты только
 * пишут `chunk-NN.output.json`, остальное — здесь. Доступ к Google — через `CommandDeps` (в тестах — заглушки).
 */
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { RELATION_OVERRIDES } from '../../src/modules/sheets-qa/sheets-qa.config';
import type { LoadedBook } from './book-loader';
import { validateChunk, type ChunkOutput, type ValidatedChunk } from './chunk-validate';
import { buildCoverageReport, type BatchEntry, type CoverageReport } from './coverage-report';
import { designProgramsOf, designSheetOf, matchDesignPrograms, type DesignMatchResult } from './design-match';
import { designProvenance, provenanceOriginRow, summarizeProvenance, type ProvenanceEntry } from './design-provenance';
import { buildChunkInputs, chunkFile, headerRowsOf, type ChunkInput } from './extract-input';
import { applyFieldInsertion, buildHeader, insertFields, type DictionaryField, type Header, type HeaderGateway } from './header';
import { buildManifest, type Manifest, type ManifestProgram } from './manifest';
import { mbRowsOf, type MbLinkOptions } from './price-mb-link';
import { reconcile, type ReconcileReport } from './reconcile';
import {
    BATCH_COLUMN,
    lastFilledRow,
    mergeBatch,
    STATUS_COLUMN,
    STATUS_REVIEWED,
    type BatchProgram,
    type BatchValue,
    type CellLink,
    type MergeResult,
    type SheetGrid,
    type SheetsGateway,
} from './sheet-merge';
import { sameSheet } from './sheet-names';
import { EXCLUDED_SHEET_NAMES, PRICE_LINK_RULES, PRICE_SOURCES, type SheetSource } from './sources';
import {
    DESIGN_BATCH,
    dictionaryRow,
    fieldsOf,
    headerColumns,
    layoutOf,
    maxProgramNumber,
    programId,
    SERVICE_FIELDS,
    SUMMARY,
    type FieldInfo,
    type HeaderColumn,
} from './summary-table';
import { cellRef, columnIndex, columnLetter } from './types';

/** Операции над сводной таблицей. */
export interface SummaryGateway extends SheetsGateway, HeaderGateway {
    writeRange(sheet: string, startRow: number, startColumn: number, rows: string[][]): Promise<void>;
}

export interface CommandDeps {
    /** Папка пачек `price-policy-rag/data/unified/batches`. */
    readonly batchesDir: string;
    readonly summary: SummaryGateway;
    /** Книга по короткому имени (`cp`) из `raw-data-liks-list.json`. */
    readonly loadBook: (book: string) => Promise<LoadedBook>;
    readonly log: (line: string) => void;
}

export interface Write {
    readonly op: 'appendRows' | 'insertColumns' | 'writeHeader' | 'writeRange';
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

export function sourceOf(sheet: string): SheetSource {
    const source = PRICE_SOURCES.find((s) => sameSheet(s.sheet, sheet));
    if (!source) throw new Error(`Лист «${sheet}» не описан в PRICE_SOURCES`);
    return source;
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
 * испортила бы строки 1–4, которые эксперт правил руками.
 */
export function assertHeaderReproducible(grid: SheetGrid, columns: readonly HeaderColumn[]): void {
    const { layout, dictionary } = layoutOf(columns);
    const { rows } = buildHeader(layout, dictionary);
    const diffs: string[] = [];
    rows.forEach((row, r) => {
        row.forEach((value, c) => {
            const actual = grid.rows[r]?.[c]?.value ?? '';
            if (actual.trim() !== value.trim()) diffs.push(`${columnLetter(c)}${r + 1}: «${actual}» -> «${value}»`);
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

export async function headerCommand(deps: CommandDeps, args: { batch: string }): Promise<{ file: string; fields: number }> {
    const [programs, dictionary] = await Promise.all([deps.summary.readGrid(SUMMARY.programsSheet), deps.summary.readGrid(SUMMARY.dictionarySheet)]);
    const fields = fieldsOf(programs, dictionary);
    const dir = batchDir(deps, args.batch);
    await mkdir(dir, { recursive: true });
    const file = join(dir, 'fields.json');
    await writeJson(file, fields);
    return { file, fields: fields.length };
}

// ---------- extract-input ----------

export async function extractInputCommand(
    deps: CommandDeps,
    args: { book: string; sheet: string; batch: string; chunk: number },
): Promise<{ dir: string; chunks: number; programs: number; existing: Record<string, string> }> {
    const source = sourceOf(args.sheet);
    const [loaded, grid] = await Promise.all([deps.loadBook(args.book), deps.summary.readGrid(SUMMARY.programsSheet)]);
    const manifest = scopedManifest(loaded, source);
    // программы дизайна этого листа уже есть в таблице: слияние их не перезапишет (D7)
    const designs = designProgramsOf(grid).filter((d) => {
        const sheet = designSheetOf(d.org, d.level);
        return sheet !== undefined && sameSheet(sheet, source.sheet);
    });
    const design = matchDesignPrograms(designs, manifest.programs, rowCellsOf(loaded));
    const existing = new Map<string, string>(design.matches.map((m) => [m.manifestId, m.programId]));
    const chunks = buildChunkInputs({ loaded, source, manifest, linkOptions: linkOptionsOf(loaded), batch: args.batch, chunkSize: args.chunk, existing });

    const dir = batchDir(deps, args.batch);
    await mkdir(dir, { recursive: true });
    for (const n of await chunkNumbers(dir, 'input')) await rm(join(dir, chunkFile(n, 'input')));
    await writeJson(join(dir, 'manifest.json'), { book: args.book, sheet: source.sheet, programs: manifest.programs, skipped: manifest.skipped, skippedSheets: manifest.skippedSheets });
    await writeJson(join(dir, 'design-map.json'), design);
    for (const chunk of chunks) await writeJson(join(dir, chunkFile(chunk.chunk, 'input')), chunk);
    return { dir, chunks: chunks.length, programs: manifest.programs.length, existing: Object.fromEntries(existing) };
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

export async function validateCommand(
    deps: CommandDeps,
    args: { batch: string },
): Promise<{ chunks: number; validated: number; missingOutputs: number[]; passed: number; rejected: number; missingPrograms: string[] }> {
    const dir = batchDir(deps, args.batch);
    const fieldsFile = join(dir, 'fields.json');
    if (!existsSync(fieldsFile)) throw new Error(`Нет ${fieldsFile}: сначала подкоманда header`);
    const fields = await readJson<FieldInfo[]>(fieldsFile);
    const proposed = await proposedFieldIds(dir);
    const inputs = await chunkNumbers(dir, 'input');
    const missingOutputs: number[] = [];
    let passed = 0;
    let rejected = 0;
    const missingPrograms: string[] = [];
    let validated = 0;
    for (const n of inputs) {
        const outputFile = join(dir, chunkFile(n, 'output'));
        if (!existsSync(outputFile)) {
            missingOutputs.push(n);
            continue;
        }
        const input = await readJson<ChunkInput>(join(dir, chunkFile(n, 'input')));
        const result = validateChunk(input, await readJson<ChunkOutput>(outputFile), fields, proposed);
        await writeJson(join(dir, chunkFile(n, 'validated')), result);
        validated++;
        passed += result.summary.passed;
        rejected += result.summary.rejected;
        missingPrograms.push(...result.summary.missingPrograms);
    }
    const summary = { chunks: inputs.length, validated, missingOutputs, passed, rejected, missingPrograms };
    await writeJson(join(dir, 'validate.json'), summary);
    return summary;
}

async function validatedChunks(dir: string): Promise<{ inputs: number[]; chunks: ValidatedChunk[] }> {
    const inputs = await chunkNumbers(dir, 'input');
    const chunks: ValidatedChunk[] = [];
    for (const n of await chunkNumbers(dir, 'validated')) chunks.push(await readJson<ValidatedChunk>(join(dir, chunkFile(n, 'validated'))));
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

    const grid = await deps.summary.readGrid(SUMMARY.programsSheet);
    if (isAlreadyMerged(grid, args.batch)) throw new Error(`Пачка ${args.batch} уже слита в лист программ: повторное слияние запрещено`);
    const columns = new Set(headerColumns(grid).map((c) => c.id));
    const findings = await reviewFindings(dir);
    const errors = new Map(findings.filter((f) => f.verdict === 'ошибка').map((f) => [`${f.manifestId}\u0000${f.fieldId}`, f]));

    let next = maxProgramNumber(grid);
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
            const id = p.existingProgramId ?? programId(++next);
            assigned.push({ manifestId: p.manifestId, programId: id, existing: p.existingProgramId !== undefined });
            programs.push({ programId: id, values });
        }
    }

    const gateway = new RecordingGateway(deps.summary, !args.dryRun);
    const result = await mergeBatch(gateway, programs, {
        programsSheet: SUMMARY.programsSheet,
        originSheet: SUMMARY.originSheet,
        batch: args.batch,
        idFieldId: SUMMARY.idFieldId,
        headerIdRow: SUMMARY.headerIdRow,
    });
    const programWrite = gateway.writes.find((w) => w.op === 'appendRows' && w.sheet === SUMMARY.programsSheet);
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
): Promise<{ added: { id: string; column: string }[]; writes: Write[] }> {
    const dir = batchDir(deps, args.batch);
    const approved = (await readJsonIfExists<DictionaryField[]>(join(dir, 'new-fields.approved.json'))) ?? [];
    return insertDictionaryFields(deps, approved, args.dryRun);
}

/** Вставка полей (D2): колонки в конец своей группы, шапка 1–4, строки словаря и пересчёт букв колонок в словаре. */
async function insertDictionaryFields(
    deps: CommandDeps,
    fields: readonly DictionaryField[],
    dryRun: boolean,
): Promise<{ added: { id: string; column: string }[]; writes: Write[] }> {
    const grid = await deps.summary.readGrid(SUMMARY.programsSheet);
    const columns = headerColumns(grid);
    const fresh = fields.filter((f, i) => !columns.some((c) => c.id === f.id) && fields.findIndex((x) => x.id === f.id) === i);
    const gateway = new RecordingGateway(deps.summary, !dryRun);
    if (fresh.length === 0) return { added: [], writes: [] };
    for (const f of fresh) {
        if (!/^[a-z][\w.]*$/.test(f.id) || !f.group || !f.title) throw new Error(`Поле без ID/группы/заголовка: ${JSON.stringify(f)}`);
    }
    assertHeaderReproducible(grid, columns);
    const { layout, dictionary } = layoutOf(columns);
    const finalLayout = dryRun ? insertFields(layout, fresh) : await applyFieldInsertion(gateway, SUMMARY.programsSheet, layout, fresh, dictionary);
    if (dryRun) {
        // план без записи: те же вставки, что сделал бы applyFieldInsertion
        let current = [...layout];
        for (const f of fresh) {
            const nextLayout = insertFields(current, [f]);
            await gateway.insertColumns(SUMMARY.programsSheet, nextLayout.findIndex((c) => c.id === f.id), 1);
            current = nextLayout;
        }
        await gateway.writeHeader(SUMMARY.programsSheet, buildHeader(current, [...dictionary, ...fresh]));
    }
    const letterOf = new Map(finalLayout.map((c, i) => [c.id, columnLetter(i)]));

    const dict = await deps.summary.readGrid(SUMMARY.dictionarySheet);
    const known = new Set(dict.rows.slice(1).map((r) => r[0]?.value.trim() ?? ''));
    const newRows = fresh.filter((f) => !known.has(f.id)).map((f) => dictionaryRow(f, letterOf.get(f.id) ?? ''));
    const last = lastFilledRow(dict);
    // буквы колонок существующих строк словаря сдвигаются вместе со вставкой
    const letters = dict.rows.slice(1, last).map((r) => [letterOf.get(r[0]?.value.trim() ?? '') ?? r[1]?.value ?? '']);
    if (letters.some((l, i) => l[0] !== (dict.rows[i + 1]?.[1]?.value ?? ''))) await gateway.writeRange(SUMMARY.dictionarySheet, 2, 1, letters);
    if (newRows.length > 0) await gateway.appendRows(SUMMARY.dictionarySheet, last + 1, newRows);
    return { added: fresh.map((f) => ({ id: f.id, column: letterOf.get(f.id) ?? '' })), writes: gateway.writes };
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
    const grid = await deps.summary.readGrid(SUMMARY.programsSheet);
    const report = reconcile(grid, merge.programs, {
        idFieldId: SUMMARY.idFieldId,
        headerIdRow: SUMMARY.headerIdRow,
        skipProgramIds: merge.assigned.filter((a) => a.existing).map((a) => a.programId),
    });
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
