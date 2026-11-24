import type { SectionValue } from './catalog-details';

/**
 * Рекурсивно убирает из значения раздела null, пустые и пробельные строки, пустые объекты и списки.
 * Полностью пустое значение - undefined. 0 и false остаются: это данные.
 */
function isSectionList(value: SectionValue): value is readonly SectionValue[] {
    return Array.isArray(value);
}

function isSectionRecord(value: SectionValue): value is Readonly<Record<string, SectionValue>> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function compactSection(value: SectionValue | undefined): SectionValue | undefined {
    if (value === undefined || value === null) return undefined;
    if (typeof value === 'string') return value.trim() === '' ? undefined : value;
    if (isSectionList(value)) {
        const items = value.flatMap((item) => {
            const compacted = compactSection(item);
            return compacted === undefined ? [] : [compacted];
        });
        return items.length === 0 ? undefined : items;
    }
    if (isSectionRecord(value)) {
        const entries = Object.entries(value).flatMap(([key, item]) => {
            const compacted = compactSection(item);
            return compacted === undefined ? [] : [[key, compacted] as const];
        });
        return entries.length === 0 ? undefined : Object.fromEntries(entries);
    }
    return value;
}
