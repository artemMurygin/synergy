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
 * Укладывает ответ search_catalog в предел символов (D9): карточки программ отбрасываются с конца,
 * related_courses - только когда с ними не помещается ни одной программы.
 */
export function fitSearchResponse(
    fullPayload: { readonly results: readonly unknown[] } & Json,
    maxChars: number,
): string {
    const full = JSON.stringify(fullPayload);
    if (full.length <= maxChars) return full;

    const { related_courses: related, ...withoutRelated } = fullPayload;
    const payloads: readonly (Json & { readonly results: readonly unknown[] })[] =
        related === undefined ? [fullPayload] : [fullPayload, withoutRelated];
    for (const payload of payloads) {
        const cut = cutResults(payload, maxChars, payload === payloads[payloads.length - 1]);
        if (cut !== null) return cut;
    }
    for (const minimal of [{ truncated: true, hint: CARDS_HINT }, { truncated: true }]) {
        const text = JSON.stringify(minimal);
        if (text.length <= maxChars) return text;
    }
    return '{}'.slice(0, Math.max(0, maxChars));
}

/** Наибольшее число карточек, которое помещается; сначала с фасетами, затем без них. */
function cutResults(
    payload: Json & { readonly results: readonly unknown[] },
    maxChars: number,
    allowEmpty: boolean,
): string | null {
    const { facets: _facets, relax_hints: _relax, ...bare } = payload;
    for (const base of [payload, bare]) {
        const build = (n: number): string =>
            JSON.stringify({
                ...base,
                results: payload.results.slice(0, n),
                has_more: true,
                truncated: true,
                shown: n,
                hint: CARDS_HINT,
            });
        let lo = 0;
        let hi = payload.results.length;
        while (lo < hi) {
            const mid = Math.ceil((lo + hi) / 2);
            if (build(mid).length <= maxChars) lo = mid;
            else hi = mid - 1;
        }
        const result = build(lo);
        if (result.length <= maxChars && (lo > 0 || (allowEmpty && base === bare))) return result;
    }
    return null;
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
