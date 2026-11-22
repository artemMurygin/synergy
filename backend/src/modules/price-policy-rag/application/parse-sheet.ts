import type { SourceCell, SourceGrid, SourceRecord } from '../domain/catalog-source';
import { MissingColumnsError } from '../domain/errors';
import { QUALIFICATION_SHEET_NAME, type SheetSpec } from './sheet-specs';

const LABELS_ROW_INDEX = 3;
const FIELD_IDS_ROW_INDEX = 4;
const FIRST_DATA_ROW_INDEX = 5;
const EMPTY_CELL: SourceCell = { value: '', links: [] };
const QUALIFICATION_REQUIRED_HEADERS = [
    'факультет',
    'название',
    'речевой модуль вход',
    'стоимость',
    'варианты оплаты',
    'срок обучения',
    'презентация',
    'учебный план',
    'бриф',
];
const QUALIFICATION_IGNORED_HEADERS = ['демо-доступ'];

export interface ParsedSheet {
    readonly records: SourceRecord[];
    readonly unknownColumns: string[];
    readonly skippedRows: number;
}

function isBlank(cell: SourceCell | undefined): boolean {
    return cell === undefined || cell.value.trim() === '';
}

export function parseSheet(grid: SourceGrid, spec: SheetSpec): ParsedSheet {
    const idRow = grid.rows[FIELD_IDS_ROW_INDEX] ?? [];
    const labelRow = grid.rows[LABELS_ROW_INDEX] ?? [];
    const columnByFieldId = new Map<string, number>();
    idRow.forEach((cell, index) => {
        const fieldId = cell.value.trim();
        if (fieldId !== '' && !columnByFieldId.has(fieldId)) {
            columnByFieldId.set(fieldId, index);
        }
    });

    const missing = spec.required.filter((fieldId) => !columnByFieldId.has(fieldId));
    if (!columnByFieldId.has(spec.idField) && !missing.includes(spec.idField)) {
        missing.unshift(spec.idField);
    }
    if (missing.length > 0) {
        throw new MissingColumnsError(spec.sheet, missing);
    }

    const knownIds = new Set(spec.known);
    const unknownColumns = [...columnByFieldId.keys()].filter(
        (fieldId) =>
            fieldId !== spec.idField && !knownIds.has(fieldId) && !spec.knownPattern.test(fieldId),
    );
    const labels = new Map<string, string>();
    for (const [fieldId, column] of columnByFieldId) {
        labels.set(fieldId, (labelRow[column]?.value ?? '').trim());
    }
    const idColumn = columnByFieldId.get(spec.idField) ?? -1;

    const records: SourceRecord[] = [];
    let skippedRows = 0;
    for (const row of grid.rows.slice(FIRST_DATA_ROW_INDEX)) {
        const sourceId = (row[idColumn]?.value ?? '').trim();
        if (sourceId === '') {
            skippedRows += 1;
            continue;
        }
        const cells = new Map<string, SourceCell>();
        for (const [fieldId, column] of columnByFieldId) {
            cells.set(fieldId, row[column] ?? EMPTY_CELL);
        }
        records.push({ sourceId, cells, labels });
    }
    return { records, unknownColumns, skippedRows };
}

function normalizeHeader(raw: string): string {
    const firstLine = raw.split(/\r?\n/)[0] ?? '';
    return firstLine.toLowerCase().replace(/[()]/g, ' ').replace(/\s+/g, ' ').trim();
}

export function parseQualificationSheet(grid: SourceGrid): SourceRecord[] {
    const headerRow = grid.rows[0] ?? [];
    const columns: { key: string; label: string; index: number }[] = [];
    headerRow.forEach((cell, index) => {
        const key = normalizeHeader(cell.value);
        if (
            key === '' ||
            QUALIFICATION_IGNORED_HEADERS.includes(key) ||
            columns.some((column) => column.key === key)
        ) {
            return;
        }
        const label = (cell.value.split(/\r?\n/)[0] ?? '').trim();
        columns.push({ key, label, index });
    });

    const missing = QUALIFICATION_REQUIRED_HEADERS.filter(
        (header) => !columns.some((column) => column.key === header),
    );
    if (missing.length > 0) {
        throw new MissingColumnsError(QUALIFICATION_SHEET_NAME, missing);
    }

    const labels = new Map(columns.map((column) => [column.key, column.label]));
    const records: SourceRecord[] = [];
    for (const row of grid.rows.slice(1)) {
        if (row.every(isBlank)) {
            continue;
        }
        const cells = new Map<string, SourceCell>();
        for (const column of columns) {
            cells.set(column.key, row[column.index] ?? EMPTY_CELL);
        }
        records.push({ sourceId: '', cells, labels });
    }
    return records;
}
