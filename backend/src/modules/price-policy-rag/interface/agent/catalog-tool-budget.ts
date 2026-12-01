/** Разделы деталей, которые не усекаются никогда. */
const PROTECTED_SECTIONS: ReadonlySet<string> = new Set(['overview', 'prices']);

const CARDS_HINT =
    'Ответ усечён по размеру: показаны первые карточки. Уточните запрос фильтрами или сузьте limit.';
const DETAILS_HINT =
    'Длинные разделы усечены по размеру: запросите нужные разделы отдельно или меньше записей за раз.';
const CUT_MARK = '… [усечено]';
const SECTION_DROPPED = '[усечено по размеру, запросите раздел отдельно]';
const MIN_SECTION_CHARS = 200;

type Json = Record<string, unknown>;

const size = (value: unknown): number => JSON.stringify(value).length;

/**
 * Укладывает ответ search_catalog в предел символов: сначала отбрасывается related_courses (D9),
 * затем карточки программ с конца.
 */
export function fitSearchResponse(
    fullPayload: { readonly results: readonly unknown[] } & Json,
    maxChars: number,
): string {
    const full = JSON.stringify(fullPayload);
    if (full.length <= maxChars) return full;

    const { related_courses: _related, ...withoutRelated } = fullPayload;
    const payload = withoutRelated as typeof fullPayload;
    const noRelated = JSON.stringify(payload);
    if (noRelated.length <= maxChars) return noRelated;

    const build = (n: number, withFacets: boolean): string => {
        const { facets: _facets, relax_hints: _relax, ...rest } = payload as Json;
        const base = withFacets ? (payload as Json) : rest;
        return JSON.stringify({
            ...base,
            results: payload.results.slice(0, n),
            truncated: true,
            shown: n,
            hint: CARDS_HINT,
        });
    };
    for (const withFacets of [true, false]) {
        let lo = 0;
        let hi = payload.results.length;
        while (lo < hi) {
            const mid = Math.ceil((lo + hi) / 2);
            if (build(mid, withFacets).length <= maxChars) lo = mid;
            else hi = mid - 1;
        }
        const result = build(lo, withFacets);
        if (result.length <= maxChars && (lo > 0 || !withFacets)) return result;
    }
    for (const minimal of [
        { truncated: true, total: payload.total, hint: CARDS_HINT },
        { truncated: true, total: payload.total },
        { truncated: true },
    ]) {
        const text = JSON.stringify(minimal);
        if (text.length <= maxChars) return text;
    }
    return '{}'.slice(0, Math.max(0, maxChars));
}

interface Cut {
    readonly sections: Json;
    readonly key: string;
}

/** Укладывает ответ get_details: длинные текстовые разделы обрезаются, overview и prices целы. */
export function fitDetailsResponse(
    payload: { readonly records: readonly Json[] } & Json,
    maxChars: number,
): string {
    if (size(payload) <= maxChars) return JSON.stringify(payload);

    const records = payload.records.map((rec) => ({
        ...rec,
        sections: { ...(rec.sections as Json) },
    }));
    const build = (): string =>
        JSON.stringify({ ...payload, records, truncated: true, hint: DETAILS_HINT });

    const cuts: Cut[] = records.flatMap((rec) =>
        Object.keys(rec.sections)
            .filter((key) => !PROTECTED_SECTIONS.has(key))
            .map((key) => ({ sections: rec.sections, key })),
    );
    const weight = (cut: Cut): number => size(cut.sections[cut.key]);

    // Сначала самый тяжёлый раздел укорачивается вдвое, пока не уложимся или не дойдём до минимума.
    for (;;) {
        if (build().length <= maxChars) return build();
        const target = cuts
            .filter((cut) => {
                const value = cut.sections[cut.key];
                return (
                    typeof value === 'string' && value.length > MIN_SECTION_CHARS + CUT_MARK.length
                );
            })
            .sort((a, b) => weight(b) - weight(a))
            .at(0);
        if (target === undefined) break;
        const text = target.sections[target.key] as string;
        const keep = Math.max(MIN_SECTION_CHARS, Math.floor((text.length - CUT_MARK.length) / 2));
        target.sections[target.key] = `${text.slice(0, keep)}${CUT_MARK}`;
    }
    // Всё ещё много: разделы целиком заменяются пометкой, начиная с самых тяжёлых.
    for (const cut of [...cuts].sort((a, b) => weight(b) - weight(a))) {
        if (build().length <= maxChars) break;
        cut.sections[cut.key] = SECTION_DROPPED;
    }
    const result = build();
    if (result.length <= maxChars) return result;
    for (const minimal of [
        { truncated: true, not_found: payload.not_found, hint: DETAILS_HINT },
        { truncated: true },
    ]) {
        const text = JSON.stringify(minimal);
        if (text.length <= maxChars) return text;
    }
    return '{}'.slice(0, Math.max(0, maxChars));
}
