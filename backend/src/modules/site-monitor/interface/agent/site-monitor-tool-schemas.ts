import { z } from 'zod';
import { ArgumentInvalidError } from '../../../../shared/errors';
import { CHANGE_TAGS } from '../../domain/change-tag';

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const REMOVED_REASONS = [
    'removed_from_sitemap',
    'http_404',
    'http_410',
    'absent_in_new_snapshot',
] as const;

const date = z.string().regex(DATE_PATTERN).describe('Дата YYYY-MM-DD');
const dateRef = z
    .union([z.string().regex(DATE_PATTERN), z.literal('latest')])
    .describe('Дата YYYY-MM-DD или latest (последний опубликованный отчёт)');

/** Входы инструментов: строгие, без `userId` (пользователь берётся из контекста запуска). */
export const ListDaysInput = z
    .object({
        before: date.optional().describe('Только дни раньше этой даты'),
        limit: z.number().int().min(1).max(100).optional().describe('Сколько дней, 1..100'),
    })
    .strict();

export const DaySummaryInput = z.object({ date: dateRef }).strict();

export const SearchChangesInput = z
    .object({
        from: date.describe('Начало периода YYYY-MM-DD'),
        to: date.describe('Конец периода YYYY-MM-DD, не более 92 дней от from'),
        tags: z
            .array(z.enum(CHANGE_TAGS))
            .optional()
            .describe(`Метки карточек: ${CHANGE_TAGS.join(', ')}`),
        substantive: z.boolean().optional().describe('true: только содержательные изменения'),
        section: z.string().optional().describe('Раздел сайта, например /media'),
        q: z
            .string()
            .min(2)
            .max(200)
            .optional()
            .describe('Подстрока без учёта регистра, 2..200 символов; бери основу слова'),
        limit: z.number().int().min(1).max(50).optional().describe('1..50, по умолчанию 20'),
        cursor: z.string().optional().describe('nextCursor из прошлого ответа'),
    })
    .strict();

export const GetCardInput = z
    .object({ date, cardId: z.string().min(1).describe('id карточки из поиска') })
    .strict();

export const PagesInput = z
    .object({
        date,
        kind: z.enum(['added', 'removed']).describe('added — новые, removed — удалённые'),
        section: z.string().optional().describe('Раздел сайта'),
        q: z.string().min(2).max(200).optional().describe('Подстрока в названии или адресе'),
        reason: z
            .enum(REMOVED_REASONS)
            .optional()
            .describe('Причина удаления, только при kind=removed'),
        limit: z.number().int().min(1).max(100).optional().describe('1..100, по умолчанию 30'),
    })
    .strict()
    .superRefine((value, ctx) => {
        if (value.reason !== undefined && value.kind !== 'removed') {
            ctx.addIssue({
                code: 'custom',
                path: ['reason'],
                message: 'reason is allowed only with kind=removed',
            });
        }
    });

export const PageHistoryInput = z
    .object({
        page: z.string().min(1).describe('Адрес страницы: https://synergy.ru/media или /media'),
        from: date.describe('Начало периода YYYY-MM-DD'),
        to: date.describe('Конец периода YYYY-MM-DD, не более 92 дней от from'),
        limit: z
            .number()
            .int()
            .min(1)
            .max(100)
            .optional()
            .describe('1..100, по умолчанию 100; показываются последние события'),
    })
    .strict();

export const ReliabilityInput = z.object({ date }).strict();

export const siteMonitorQuerySchema = z
    .object({
        sql: z
            .string()
            .min(10)
            .max(8000)
            .describe(
                'Один запрос SELECT (или WITH ... SELECT) к представлениям sm_*, 10..8000 символов',
            ),
    })
    .strict();

export type ListDaysArgs = z.infer<typeof ListDaysInput>;
export type SearchChangesArgs = z.infer<typeof SearchChangesInput>;

type Json = Record<string, unknown>;

/** Ключевые слова JSON Schema, которые langchain проверил бы сам и бросил бы исключение. */
const VALIDATION_KEYWORDS = new Set([
    'additionalProperties',
    'maximum',
    'minimum',
    'exclusiveMinimum',
    'exclusiveMaximum',
    'maxItems',
    'minItems',
    'maxLength',
    'minLength',
    'pattern',
    'format',
    'required',
]);

/**
 * Схема для модели без жёсткой проверки на стороне langchain: ошибки входа инструмент
 * возвращает сам (строгий zod внутри). Ограничения остаются в описании поля.
 */
function loosen(node: unknown): unknown {
    if (Array.isArray(node)) return node.map(loosen);
    if (node === null || typeof node !== 'object') return node;
    const source = node as Json;
    const out: Json = {};
    for (const [key, value] of Object.entries(source)) {
        if (VALIDATION_KEYWORDS.has(key) || key === 'enum' || key === 'const') continue;
        out[key] = key === 'properties' ? loosenProperties(value as Json) : loosen(value);
    }
    if (Array.isArray(source.enum)) {
        const hint = `Допустимо: ${source.enum.map(String).join(', ')}`;
        out.description =
            typeof out.description === 'string' ? `${out.description}. ${hint}` : hint;
    }
    return out;
}

function loosenProperties(properties: Json): Json {
    return Object.fromEntries(Object.entries(properties).map(([k, v]) => [k, loosen(v)]));
}

const jsonSchema = (schema: z.ZodType): Json =>
    loosen(z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' })) as Json;

export const SITE_MONITOR_TOOL_JSON_SCHEMAS = {
    list_days: jsonSchema(ListDaysInput),
    day_summary: jsonSchema(DaySummaryInput),
    search_changes: jsonSchema(SearchChangesInput),
    get_card: jsonSchema(GetCardInput),
    pages: jsonSchema(PagesInput),
    page_history: jsonSchema(PageHistoryInput),
    reliability: jsonSchema(ReliabilityInput),
    query: jsonSchema(siteMonitorQuerySchema),
} as const;

export interface InvalidInput {
    status: 'invalid_input';
    message: string;
}

export function formatInputError(error: z.ZodError): InvalidInput {
    const message = error.issues
        .map((issue) => {
            const path = issue.path.map(String).join('.');
            return path === '' ? issue.message : `${path}: ${issue.message}`;
        })
        .join('; ');
    return { status: 'invalid_input', message };
}

const SITE_HOSTS = new Set(['synergy.ru', 'www.synergy.ru']);

/**
 * Адрес страницы в путь: принимает `https://synergy.ru/media`, `synergy.ru/media`, `/media`;
 * чужой домен или схема — ArgumentInvalidError.
 */
export function normalizeSitePage(raw: string): string {
    const value = raw.trim();
    if (value.startsWith('/')) return value;
    const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? value : `https://${value}`;
    let url: URL;
    try {
        url = new URL(withScheme);
    } catch {
        throw new ArgumentInvalidError(`Not a synergy.ru page address: ${raw}`);
    }
    if (!['http:', 'https:'].includes(url.protocol) || !SITE_HOSTS.has(url.hostname)) {
        throw new ArgumentInvalidError('Only synergy.ru pages are supported');
    }
    const path = url.pathname.replace(/\/+$/, '');
    return path === '' ? '/' : path;
}
