import { normalizeEmpty } from './empty-value';

export interface NoteEntry {
    readonly label: string;
    readonly value: string;
}

/** Правило 10: «подпись: значение» через перевод строки, пустые значения пропускаются; нет записей -> null. */
export function buildNotes(entries: readonly NoteEntry[]): string | null {
    const lines: string[] = [];
    for (const { label, value } of entries) {
        const text = normalizeEmpty(value);
        if (text !== null) lines.push(`${label}: ${text}`);
    }
    return lines.length === 0 ? null : lines.join('\n');
}
