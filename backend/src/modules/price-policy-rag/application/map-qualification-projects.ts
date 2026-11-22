import type { CatalogWarning, QualificationProjectRow } from '../domain/catalog-plan';
import type { SourceRecord } from '../domain/catalog-source';
import { normalizeEmpty } from '../domain/normalization/empty-value';
import { formatMaterialLinks } from '../domain/normalization/material-links';
import { buildNotes, type NoteEntry } from '../domain/normalization/notes';
import { parsePrice } from '../domain/normalization/price';
import type { IdGenerator } from './id-generator';

export interface QualificationProjectsPart {
    readonly rows: QualificationProjectRow[];
    readonly warnings: CatalogWarning[];
}

export type QualificationLinkReason = 'нет факультета' | 'факультет не совпал' | 'нет проекта';

export type QualificationLink =
    | { readonly projectId: string }
    | { readonly projectId: null; readonly reason?: QualificationLinkReason };

const KNOWN_KEYS: ReadonlySet<string> = new Set([
    'факультет',
    'название',
    'речевой модуль вход',
    'стоимость',
    'варианты оплаты',
    'срок обучения',
    'презентация',
    'учебный план',
    'бриф',
]);

function text(record: SourceRecord, key: string): string | null {
    return normalizeEmpty(record.cells.get(key)?.value);
}

function material(record: SourceRecord, key: string): string | null {
    const cell = record.cells.get(key);
    return cell ? formatMaterialLinks(cell, record.labels.get(key) ?? '') : null;
}

/** Нормализация названия: обрезка, схлопывание пробелов, регистр не важен, ё = е. */
export function normalizeProjectName(raw: string): string {
    return raw.replace(/\s+/g, ' ').trim().toLowerCase().replace(/ё/g, 'е');
}

/** Факультет без адреса: текст до « м. » или « г. ». */
function facultyWithoutAddress(raw: string): string {
    const lower = raw.toLowerCase();
    const cuts = [' м. ', ' г. ']
        .map((marker) => lower.indexOf(marker))
        .filter((index) => index >= 0);
    const head = cuts.length > 0 ? raw.slice(0, Math.min(...cuts)) : raw;
    return normalizeProjectName(head);
}

export function mapQualificationProjects(
    records: readonly SourceRecord[],
    ids: IdGenerator,
): QualificationProjectsPart {
    const rows: QualificationProjectRow[] = [];
    const warnings: CatalogWarning[] = [];

    for (const record of records) {
        const noteEntries: NoteEntry[] = [];
        const priceRaw = text(record, 'стоимость');
        const parsed = priceRaw === null ? null : parsePrice(priceRaw);
        let price: number | null = null;
        if (parsed?.kind === 'amount') {
            price = parsed.amount;
            if (parsed.note !== undefined) noteEntries.push({ label: 'цена', value: parsed.note });
        } else if (parsed?.kind === 'unparsed') {
            noteEntries.push({ label: 'цена', value: parsed.raw });
            warnings.push({ kind: 'price', value: parsed.raw, sourceIds: [] });
        }
        for (const [key, cell] of record.cells) {
            if (KNOWN_KEYS.has(key)) continue;
            noteEntries.push({ label: record.labels.get(key) ?? key, value: cell.value });
        }

        rows.push({
            id: ids(),
            faculty: text(record, 'факультет'),
            name: text(record, 'название') ?? '',
            introSpeech: text(record, 'речевой модуль вход'),
            price,
            paymentOptions: text(record, 'варианты оплаты'),
            duration: text(record, 'срок обучения'),
            presentation: material(record, 'презентация'),
            curriculum: material(record, 'учебный план'),
            brief: material(record, 'бриф'),
            notes: buildNotes(noteEntries),
        });
    }
    return { rows, warnings };
}

/**
 * D7: связь по нормализованному названию. Факультет программы без адреса равен факультету
 * проекта у ровно одного — связь; единственный проект с названием — связь без проверки
 * факультета; иначе пусто с причиной. Подстрока не используется.
 */
export function linkQualificationProject(
    program: { readonly projectName: string | null; readonly faculty: string | null },
    projects: readonly QualificationProjectRow[],
): QualificationLink {
    const name = normalizeEmpty(program.projectName);
    if (name === null) return { projectId: null };

    const key = normalizeProjectName(name);
    const candidates = projects.filter((item) => normalizeProjectName(item.name) === key);
    if (candidates.length === 0) return { projectId: null, reason: 'нет проекта' };

    const faculty = normalizeEmpty(program.faculty);
    if (faculty !== null) {
        const wanted = facultyWithoutAddress(faculty);
        const matched = candidates.filter(
            (item) => item.faculty !== null && facultyWithoutAddress(item.faculty) === wanted,
        );
        if (matched.length === 1) return { projectId: matched[0].id };
    }
    if (candidates.length === 1) return { projectId: candidates[0].id };
    return { projectId: null, reason: faculty === null ? 'нет факультета' : 'факультет не совпал' };
}
