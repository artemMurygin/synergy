import type { SourceRecord } from '../domain/catalog-source';
import { MissingColumnsError } from '../domain/errors';
import { normalizeEmpty } from '../domain/normalization/empty-value';
import { parsePrice } from '../domain/normalization/price';
import { COURSES_SHEET_NAME } from './sheet-specs';

/** Значение service.batch у строк реестра короткосрочных курсов (D6). */
export const SHORT_COURSES_BATCH = '1b-10-short-courses';

const BATCH_FIELD = 'service.batch';

/** Строки одного будущего курса: одна строка листа или подгруппа склеенного реестра. */
export interface CourseGroup {
    readonly records: readonly SourceRecord[];
}

export interface GlueConflictSubgroup {
    readonly price: string;
    readonly duration: string;
    readonly sourceIds: readonly string[];
}

/** Одно название реестра с разной ценой или сроком: подгруппы стали разными курсами. */
export interface GlueConflict {
    readonly name: string;
    readonly subgroups: readonly GlueConflictSubgroup[];
}

export interface GlueResult {
    readonly groups: readonly CourseGroup[];
    readonly conflicts: readonly GlueConflict[];
}

/** Ключ названия: обрезка, схлопывание пробелов, регистр не важен, ё = е. */
export function normalizeCourseName(raw: string): string {
    return raw.replace(/\s+/g, ' ').trim().toLowerCase().replace(/ё/g, 'е');
}

function cellValue(record: SourceRecord, fieldId: string): string {
    return record.cells.get(fieldId)?.value ?? '';
}

function priceKey(record: SourceRecord): string {
    const parsed = parsePrice(cellValue(record, 'product.price'));
    if (parsed === null) return '';
    return parsed.kind === 'amount' ? String(parsed.amount) : parsed.raw;
}

interface MutableGroup {
    readonly records: SourceRecord[];
    readonly price: string;
    readonly duration: string;
}

/**
 * D6: склеиваются только строки реестра (service.batch = 1b-10-short-courses) с одним
 * названием; подгруппы по (цена, срок) — отдельные курсы, их расхождение идёт в conflicts.
 * Остальные строки дают по одной группе на строку.
 */
export function glueShortCourses(records: readonly SourceRecord[]): GlueResult {
    if (records.some((record) => !record.cells.has(BATCH_FIELD))) {
        throw new MissingColumnsError(COURSES_SHEET_NAME, [BATCH_FIELD]);
    }

    const ordered: MutableGroup[] = [];
    const byName = new Map<string, Map<string, MutableGroup>>();
    const displayName = new Map<string, string>();

    for (const record of records) {
        const isRegistry = normalizeEmpty(cellValue(record, BATCH_FIELD)) === SHORT_COURSES_BATCH;
        const nameKey = normalizeCourseName(cellValue(record, 'product.name'));
        const duration = normalizeCourseName(cellValue(record, 'product.duration'));
        const price = priceKey(record);
        if (!isRegistry || nameKey === '') {
            ordered.push({ records: [record], price, duration });
            continue;
        }
        let subgroups = byName.get(nameKey);
        if (!subgroups) {
            subgroups = new Map();
            byName.set(nameKey, subgroups);
            displayName.set(nameKey, cellValue(record, 'product.name').trim());
        }
        const subKey = `${price}\u0000${duration}`;
        const existing = subgroups.get(subKey);
        if (existing) {
            existing.records.push(record);
        } else {
            const created: MutableGroup = { records: [record], price, duration };
            subgroups.set(subKey, created);
            ordered.push(created);
        }
    }

    const conflicts: GlueConflict[] = [];
    for (const [nameKey, subgroups] of byName) {
        if (subgroups.size <= 1) continue;
        conflicts.push({
            name: displayName.get(nameKey) ?? nameKey,
            subgroups: [...subgroups.values()].map((group) => ({
                price: group.price,
                duration: group.duration,
                sourceIds: group.records.map((item) => item.sourceId),
            })),
        });
    }

    return { groups: ordered.map((group) => ({ records: group.records })), conflicts };
}
