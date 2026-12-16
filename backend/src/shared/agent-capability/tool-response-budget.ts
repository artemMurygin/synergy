const DEFAULT_TRUNCATION_HINT =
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

interface ArrayPath {
    path: string[];
    len: number;
    size: number;
}

/** Описание фильтра (`echo`) обязано быть в каждом ответе и никогда не усекается. */
const PROTECTED_KEYS: ReadonlySet<string> = new Set(['echo']);

function arrayPaths(obj: Record<string, unknown>, prefix: string[]): ArrayPath[] {
    const result: ArrayPath[] = [];
    for (const [k, v] of Object.entries(obj)) {
        if (prefix.length === 0 && PROTECTED_KEYS.has(k)) continue;
        const path = [...prefix, k];
        if (Array.isArray(v)) result.push({ path, len: v.length, size: JSON.stringify(v).length });
        else if (typeof v === 'object' && v !== null) {
            result.push(...arrayPaths(v as Record<string, unknown>, path));
        }
    }
    return result;
}

/**
 * Копия с усечёнными массивами. Рядом с усечённым вложенным массивом `k` ставится `kTotal`
 * (исходная длина), чтобы не путать счётчик с разделом карточки или условием фильтра.
 */
function withKept(
    obj: Record<string, unknown>,
    prefix: string[],
    keep: ReadonlyMap<string, number>,
): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) {
        const path = [...prefix, k];
        const id = path.join('\u0000');
        if (Array.isArray(v)) {
            const n = keep.get(id) ?? v.length;
            out[k] = v.slice(0, n);
            if (n < v.length && prefix.length > 0) out[`${k}Total`] = v.length;
        } else if (typeof v === 'object' && v !== null) {
            out[k] = withKept(v as Record<string, unknown>, path, keep);
        } else out[k] = v;
    }
    return out;
}

/** Укладывает ответ тула в предел символов: компактный JSON, усечение целыми записями. */
export const ToolResponseBudget = {
    fit(
        payload: unknown,
        maxChars: number,
        hint: string = DEFAULT_TRUNCATION_HINT,
        options: { compact?: boolean } = {},
    ): string {
        const data = options.compact === false ? payload : compact(payload);
        const full = JSON.stringify(data);
        if (full.length <= maxChars) return full;

        const root: Record<string, unknown> =
            typeof data === 'object' && data !== null && !Array.isArray(data)
                ? (data as Record<string, unknown>)
                : { items: data };

        // Массивы на любой глубине (реплики лежат в transcript.lines): самые тяжёлые в JSON - первыми.
        const paths = arrayPaths(root, []).sort((a, b) => b.size - a.size);
        const keep = new Map<string, number>(paths.map((p) => [p.path.join('\u0000'), p.len]));
        const build = (): string => {
            const copy = withKept(root, [], keep);
            const topTotal = typeof root.total === 'number' ? root.total : undefined;
            const firstTop = paths.find((p) => p.path.length === 1);
            return JSON.stringify({
                ...copy,
                truncated: true,
                ...(topTotal === undefined && firstTop !== undefined
                    ? { total: firstTop.len }
                    : {}),
                hint,
            });
        };
        for (const { path, len } of paths) {
            const id = path.join('\u0000');
            let lo = 0;
            let hi = len;
            while (lo < hi) {
                const mid = Math.ceil((lo + hi) / 2);
                keep.set(id, mid);
                if (build().length <= maxChars) lo = mid;
                else hi = mid - 1;
            }
            keep.set(id, lo);
            if (lo > 0 || build().length <= maxChars) {
                const result = build();
                if (result.length <= maxChars) return result;
            }
        }

        const topArray = paths.find((p) => p.path.length === 1);
        const total = topArray?.len;
        for (const minimal of [
            { truncated: true, total, hint },
            { truncated: true, total },
            { truncated: true },
        ]) {
            const s = JSON.stringify(minimal);
            if (s.length <= maxChars) return s;
        }
        return '{}'.slice(0, Math.max(0, maxChars));
    },
};
