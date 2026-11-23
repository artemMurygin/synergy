const WHY_MAX_CHARS = 160;
const PREFIX_LENGTH = 5;
const ABOUT_PREFIXES = ['О программе', 'О курсе'];

function prefixes(text: string): string[] {
    return (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).map((word) =>
        word.slice(0, PREFIX_LENGTH),
    );
}

function clip(text: string): string {
    return text.length <= WHY_MAX_CHARS ? text : text.slice(0, WHY_MAX_CHARS);
}

/**
 * Строка «почему подошло» без модели (D9): строка summary с максимумом совпадений по префиксу
 * 5 символов, без заголовка и строк «Цены»; без запроса - первая строка «О программе»/«О курсе».
 */
export function buildWhyLine(summary: string, query: string | null | undefined): string {
    const lines = summary
        .split('\n')
        .map((item) => item.trim())
        .filter((item) => item !== '');
    const candidates = lines
        .slice(1)
        .filter((item) => !item.startsWith('Цены') && !item.startsWith('Варианты'));
    const about = candidates.find((item) => ABOUT_PREFIXES.some((p) => item.startsWith(p)));

    const queryPrefixes = new Set(prefixes(query ?? ''));
    let best: string | undefined;
    let bestScore = 0;
    if (queryPrefixes.size > 0) {
        for (const candidate of candidates) {
            const own = new Set(prefixes(candidate));
            let score = 0;
            for (const prefix of queryPrefixes) if (own.has(prefix)) score += 1;
            if (score > bestScore) {
                best = candidate;
                bestScore = score;
            }
        }
    }
    return clip(best ?? about ?? candidates.at(0) ?? '');
}
