const TRUNCATION_HINT =
    'Ответ усечён по размеру: сузьте период или фильтр (сотрудник, проект, метрика) либо задайте top-N в пределах максимума limit.';

function compact(value: unknown): unknown {
    if (typeof value === 'number')
        return Number.isFinite(value) ? Math.round(value * 10) / 10 : value;
    if (Array.isArray(value)) return value.map(compact);
    if (typeof value === 'object' && value !== null) {
        return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, compact(v)]));
    }
    return value;
}

/** Укладывает ответ тула в предел символов: компактный JSON, усечение целыми записями. */
export const ToolResponseBudget = {
    fit(payload: unknown, maxChars: number): string {
        const data = compact(payload);
        const full = JSON.stringify(data);
        if (full.length <= maxChars) return full;

        const obj: Record<string, unknown> =
            typeof data === 'object' && data !== null && !Array.isArray(data)
                ? (data as Record<string, unknown>)
                : { items: data };

        // Усекаем самый длинный массив верхнего уровня.
        let key: string | null = null;
        let keyLen = -1;
        for (const [k, v] of Object.entries(obj)) {
            if (Array.isArray(v)) {
                const len = JSON.stringify(v).length;
                if (len > keyLen) {
                    key = k;
                    keyLen = len;
                }
            }
        }

        if (key !== null) {
            const arr = obj[key] as unknown[];
            const total = typeof obj.total === 'number' ? obj.total : arr.length;
            const build = (n: number): string =>
                JSON.stringify({
                    ...obj,
                    [key]: arr.slice(0, n),
                    truncated: true,
                    total,
                    hint: TRUNCATION_HINT,
                });
            let lo = 0;
            let hi = arr.length;
            while (lo < hi) {
                const mid = Math.ceil((lo + hi) / 2);
                if (build(mid).length <= maxChars) lo = mid;
                else hi = mid - 1;
            }
            const result = build(lo);
            if (result.length <= maxChars) return result;
        }

        const total = key !== null ? (obj[key] as unknown[]).length : undefined;
        for (const minimal of [
            { truncated: true, total, hint: TRUNCATION_HINT },
            { truncated: true, total },
            { truncated: true },
        ]) {
            const s = JSON.stringify(minimal);
            if (s.length <= maxChars) return s;
        }
        return '{}'.slice(0, Math.max(0, maxChars));
    },
};
