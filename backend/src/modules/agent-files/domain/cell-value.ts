import { WorkspaceError, WorkspaceErrorCode } from './errors';

/** Предел длины текста ячейки Excel. */
export const MAX_CELL_TEXT_LENGTH = 32_767;

export type CellValue =
    | { kind: 'empty' }
    | { kind: 'text'; value: string }
    | { kind: 'number'; value: number }
    | { kind: 'boolean'; value: boolean }
    /** Дата или дата-время Excel; значение — ISO 8601 (`2026-11-23` или `2026-11-23T10:30:00.000Z`). */
    | { kind: 'date'; value: string }
    | { kind: 'formula'; formula: string };

export type CellInput = string | number | boolean | null | { formula: string } | { date: string };

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})?$/;

/**
 * Значение ячейки xlsx. Строки, начинающиеся с `=`, `+`, `-`, `@`, всегда остаются текстом
 * (защита от инъекции формул); формула создаётся только явным полем `formula`.
 */
export const CellValue = {
    from(input: CellInput): CellValue {
        if (input === null) return { kind: 'empty' };
        if (typeof input === 'number') {
            if (!Number.isFinite(input)) invalid('Число в ячейке должно быть конечным');
            return { kind: 'number', value: input };
        }
        if (typeof input === 'boolean') return { kind: 'boolean', value: input };
        if (typeof input === 'string') {
            if (input.length > MAX_CELL_TEXT_LENGTH) {
                invalid(`Текст ячейки длиннее ${String(MAX_CELL_TEXT_LENGTH)} символов`);
            }
            return { kind: 'text', value: input };
        }
        if ('date' in input) return { kind: 'date', value: normalizeDate(input.date) };
        const formula = input.formula.trim().replace(/^=/, '').trim();
        if (formula.length === 0) invalid('Формула не может быть пустой');
        return { kind: 'formula', formula };
    },
};

/** ISO-дата (`YYYY-MM-DD`) или дата-время; возвращает ISO-строку в UTC, дата без времени остаётся датой. */
function normalizeDate(raw: string): string {
    const text = raw.trim();
    const isDateOnly = DATE_ONLY.test(text);
    if (!isDateOnly && !DATE_TIME.test(text)) {
        invalid(`Некорректная дата «${raw}», ожидается ISO: 2026-11-23 или 2026-11-23T10:30:00Z`);
    }
    const parsed = new Date(isDateOnly || /(Z|[+-]\d{2}:\d{2})$/.test(text) ? text : `${text}Z`);
    if (Number.isNaN(parsed.getTime())) invalid(`Некорректная дата «${raw}»`);
    if (isDateOnly && parsed.toISOString().slice(0, 10) !== text) {
        invalid(`Некорректная дата «${raw}»`);
    }
    return isDateOnly ? text : parsed.toISOString();
}

function invalid(message: string): never {
    throw new WorkspaceError(WorkspaceErrorCode.InvalidSpec, message);
}
