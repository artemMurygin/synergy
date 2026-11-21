import { durationsIn, isCanonicalDuration, isDurationField } from './duration';

export type ExtractMethod = 'скопировано' | 'разобрано' | 'протянуто' | 'по ссылке' | 'выведено';

export interface ExtractedValue {
    readonly programId: string;
    readonly field: string;
    /** Тип поля из словаря: число или текст. */
    readonly kind: 'number' | 'text';
    readonly value: string;
    /** Ячейка-источник `книга!лист!ячейка` (имя листа как в Google). */
    readonly source: string;
    readonly method: ExtractMethod;
    readonly note?: string;
}

export interface ValidationContext {
    /** Сырой текст ячейки по ссылке; undefined — ячейки нет. */
    readonly cellText: (ref: string) => string | undefined;
    /** Ссылки на ячейки заголовков факультета/блока (для `протянуто`). */
    readonly headerRefs: ReadonlySet<string>;
    /**
     * Заголовок колонки ячейки-источника (многоуровневый, как во входе). Срок прайса часто стоит только в заголовке
     * («11 кл (ЕГЭ) 4 г 6 мес», «ПКО Очная 4 г»), а в ячейке — одна цена: такой срок подтверждается заголовком.
     */
    readonly headerText?: (ref: string) => string | undefined;
}

export type RejectCode =
    | 'source-not-found'
    | 'number-not-in-cell'
    | 'text-not-in-cell'
    | 'not-header-source'
    | 'derived-without-note'
    | 'secret-blacklisted-cell'
    | 'secret-pattern'
    | 'duration-not-canonical';

/**
 * Прочерки-заглушки: «-» в ячейке и пустая ячейка — одно и то же (решение пользователя 21.11), агенты их значением
 * не пишут (отказ `dash-placeholder` в `validateChunk`). Происхождение дизайна (пачка 0) сверяет «-» по-прежнему.
 */
export const DASH_PLACEHOLDERS: ReadonlySet<string> = new Set(['-', '—', '–']);
export const isDashPlaceholder = (value: string): boolean => DASH_PLACEHOLDERS.has(value.trim());

export interface Passed {
    readonly item: ExtractedValue;
    /** `выведено` всегда идёт на проверку эксперту (D6, D10). */
    readonly expertReview: boolean;
}

export interface Rejected {
    readonly item: ExtractedValue;
    readonly code: RejectCode;
    readonly reason: string;
}

export interface ValidationResult {
    readonly passed: Passed[];
    readonly rejected: Rejected[];
}

/** Чёрный список ячеек с секретами из «Замечаний к таблице» (D9): лист и ячейка без строки или с ней. */
const BLACKLIST: readonly { sheet: string; cell: RegExp }[] = [
    { sheet: 'МБ квалификация', cell: /^I\d*$/ },
    { sheet: 'МБ БАК', cell: /^(K36|K44|O46)$/ },
];

const SECRET_PATTERNS: readonly RegExp[] = [
    /(?:логин|login|username|пароль|password|passwd|pwd)\s*[:=\-–—]/i,
    /(?:логин|пароль)\s+\S+/i,
    /https?:\/\/[^\s]*(?:pay|payment|checkout|invoice|yookassa|robokassa|cloudpayments|tinkoff|sberbank|oplata)[^\s]*/i,
];

export function normalizeText(text: string): string {
    return text.replace(/[\s ]+/g, ' ').trim().toLowerCase();
}

/** Числа ячейки целиком: «290 000» -> «290000»; пробел (обычный, неразрывный, узкий U+202F, тонкий U+2009) склеивает только группы по три цифры, перенос строки не склеивает. */
function numbersOf(text: string): string[] {
    const tokens = text.match(/\d+(?:[ \u00a0\u202f\u2009]\d{3}(?!\d))*/g) ?? [];
    return tokens.map((token) => token.replace(/\D/g, ''));
}

function parseRef(ref: string): { sheet: string; cell: string } | undefined {
    const parts = ref.split('!');
    if (parts.length < 3) return undefined;
    return { sheet: parts.slice(1, -1).join('!'), cell: parts[parts.length - 1] };
}

export function isBlacklisted(ref: string): boolean {
    const parsed = parseRef(ref);
    if (!parsed) return false;
    return BLACKLIST.some((entry) => entry.sheet === parsed.sheet.trim() && entry.cell.test(parsed.cell));
}

export function hasSecret(text: string): boolean {
    return SECRET_PATTERNS.some((pattern) => pattern.test(text));
}

function check(item: ExtractedValue, ctx: ValidationContext): Rejected | undefined {
    const reject = (code: RejectCode, reason: string): Rejected => ({ item, code, reason });

    if (isBlacklisted(item.source)) {
        return reject('secret-blacklisted-cell', `ячейка ${item.source} в чёрном списке секретов`);
    }
    if (hasSecret(item.value)) return reject('secret-pattern', 'значение похоже на логин/пароль/платёжную ссылку');
    const duration = isDurationField(item.field);
    if (duration && !isCanonicalDuration(item.value)) {
        return reject('duration-not-canonical', `срок «${item.value}» не в каноне «N г» | «N г M мес» | «M мес»`);
    }

    if (item.method === 'выведено') {
        return item.note?.trim() ? undefined : reject('derived-without-note', 'у выведенного значения нет примечания');
    }

    const cell = ctx.cellText(item.source);
    if (cell === undefined) return reject('source-not-found', `ячейка ${item.source} не найдена`);
    if (hasSecret(cell) && normalizeText(cell).includes(normalizeText(item.value))) {
        return reject('secret-pattern', 'ячейка-источник содержит логин/пароль/платёжную ссылку');
    }
    if (item.method === 'протянуто' && !ctx.headerRefs.has(item.source)) {
        return reject('not-header-source', `источник ${item.source} не заголовок факультета/блока`);
    }
    if (item.kind === 'number') {
        const wanted = item.value.replace(/\D+/g, '');
        const found = wanted !== '' && numbersOf(cell).includes(wanted);
        return found ? undefined : reject('number-not-in-cell', `цифр ${wanted || item.value} нет в ${item.source}`);
    }
    // срок в каноне подтверждается сроком ячейки в любом написании («4,6», «5 лет», «4 г 6 м»)
    if (duration && durationsIn(cell).includes(item.value)) return undefined;
    // срок из заголовка колонки этой ячейки (в ячейке только цена)
    if (duration && durationsIn(ctx.headerText?.(item.source) ?? '').includes(item.value)) return undefined;
    return normalizeText(cell).includes(normalizeText(item.value))
        ? undefined
        : reject('text-not-in-cell', `текста нет в ${item.source}`);
}

/** Валидатор значений пачки (D6, D9): прошедшие и отказы с причиной. */
export function validateValues(items: readonly ExtractedValue[], ctx: ValidationContext): ValidationResult {
    const passed: Passed[] = [];
    const rejected: Rejected[] = [];
    for (const item of items) {
        const failure = check(item, ctx);
        if (failure) rejected.push(failure);
        else passed.push({ item, expertReview: item.method === 'выведено' });
    }
    return { passed, rejected };
}
