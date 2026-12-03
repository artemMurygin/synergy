import { FORMAT_GROUP_CODES, type FormatGroup, type FormatGroups } from './format-groups';

/** Короткие подписи групп форм обучения (D6). */
export const FORMAT_GROUP_LABELS: Readonly<Record<FormatGroup, string>> = {
    distance: 'Дистанционно',
    offline: 'Очно',
    part_time: 'Очно-заочно или заочно',
    evening_weekend: 'Вечером и в выходные',
};

export interface FormatItem {
    readonly code: string;
    readonly name: string;
}

/**
 * Коды форм -> подписи групп (D6). Форма в нескольких группах даёт подпись каждой;
 * форма вне групп остаётся полным названием. Порядок - по первому появлению, без повторов.
 */
export function shortFormats(
    formats: readonly FormatItem[],
    formatGroups: FormatGroups,
): readonly string[] {
    const labels = new Set<string>();
    for (const { code, name } of formats) {
        const groups = FORMAT_GROUP_CODES.filter((group) => formatGroups[group].includes(code));
        if (groups.length === 0) labels.add(name);
        else for (const group of groups) labels.add(FORMAT_GROUP_LABELS[group]);
    }
    return [...labels];
}
