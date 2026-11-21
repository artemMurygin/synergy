/**
 * Канон срока обучения (решение пользователя 21.11, по преобладающему формату эксперта): «N г», «N г M мес»,
 * «M мес» — без точек и склонений («4 г», «4 г 6 мес», «10 мес»). Поля сроков — `*.duration*`.
 */
export const DURATION_FIELD = /\.duration(?:_|$)/;

export const isDurationField = (fieldId: string): boolean => DURATION_FIELD.test(fieldId);

const CANONICAL = /^(?:[1-9]\d* г(?: (?:[1-9]|1[01]) мес)?|[1-9]\d* мес)$/;

export const isCanonicalDuration = (value: string): boolean => CANONICAL.test(value);

const YEARS = String.raw`(?:года|год|лет|г\.?|л\.?)`;
const MONTHS = String.raw`(?:месяцев|месяца|месяц|мес\.?|м\.?)`;
const canon = (years: number, months: number): string | undefined => {
    if (months >= 12) return undefined;
    if (years === 0) return months > 0 ? `${months} мес` : undefined;
    return months > 0 ? `${years} г ${months} мес` : `${years} г`;
};

/**
 * Срок в каноне или `undefined`, если значение неоднозначно («6 лет/5 лет 6 мес.», «2,3 года»). Понимает «5 лет»,
 * «3 года», «2г.», «4 г 6 м», «5л 6м», «6 месяцев», «N,5 года/лет» (полгода) и голое «4,6» прайсов ЦП (= 4 г 6 мес).
 */
export function normalizeDuration(text: string): string | undefined {
    const s = text.replace(/[\s ]+/g, ' ').trim();
    let m = /^(\d+) ?, ?(\d{1,2})$/.exec(s);
    if (m) return canon(Number(m[1]), Number(m[2]));
    m = new RegExp(String.raw`^(\d+)[,.]5 ?${YEARS}$`).exec(s);
    if (m) return canon(Number(m[1]), 6);
    m = new RegExp(String.raw`^(\d+) ?${YEARS}(?: ?(\d+) ?${MONTHS})?$`).exec(s);
    if (m) return canon(Number(m[1]), Number(m[2] ?? 0));
    m = new RegExp(String.raw`^(\d+) ?${MONTHS}$`).exec(s);
    if (m) return canon(0, Number(m[1]));
    return undefined;
}

/** Сроки, упомянутые в тексте ячейки, в каноне: «250 000/ 245 000 3 г 10 мес» -> ["3 г 10 мес"]; ячейка «4,6» целиком -> ["4 г 6 мес"]. */
export function durationsIn(text: string): string[] {
    const found = new Set<string>();
    const whole = normalizeDuration(text);
    if (whole) found.add(whole);
    const pattern = new RegExp(
        String.raw`(?<![\d,.])(\d+)(?:[,.]5)? ?${YEARS}(?: ?(\d+) ?${MONTHS})?(?![\p{L}])|(?<![\d,.])(\d+) ?${MONTHS}(?![\p{L}])`,
        'gu',
    );
    for (const match of text.replace(/[\s ]+/g, ' ').matchAll(pattern)) {
        const n = normalizeDuration(match[0]);
        if (n) found.add(n);
    }
    return [...found];
}
