const EMPTY_MARKERS: ReadonlySet<string> = new Set(['', '-', '—', '–']);

/** N1: пусто (`''`, `-`, `—`, `–`, одни пробелы) -> null, иначе значение с обрезанными краями. */
export function normalizeEmpty(raw: string | null | undefined): string | null {
    if (raw === null || raw === undefined) return null;
    const trimmed = raw.trim();
    return EMPTY_MARKERS.has(trimmed) ? null : trimmed;
}
