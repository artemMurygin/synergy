import { z } from 'zod';
import { SEARCH_PARAM_KEYS } from '../../domain/search-params';

const searchValue = z.union([
    z.string(),
    z.number(),
    z.boolean(),
    z.array(z.union([z.string(), z.number()])),
]);

const searchParams = z
    .record(z.string(), searchValue)
    .describe(
        `Параметры поиска hh. Допустимые ключи: ${SEARCH_PARAM_KEYS.join(', ')}. page и per_page не передавай.`,
    );

const number = z
    .number()
    .int()
    .optional()
    .describe('Сквозной номер задачи; без него берётся последняя задача пользователя');

/** Цель записи, как её вернул inspect_sheet (target). */
const sheetTarget = z
    .object({
        spreadsheetId: z.string(),
        sheetId: z.number().int(),
        sheetTitle: z.string(),
        linkColumn: z.string(),
        summaryColumn: z.string(),
        createHeaders: z.boolean(),
    })
    .strict()
    .describe('Объект target из ответа inspect_sheet, без изменений');

const criteria = z
    .object({
        mustHave: z.array(z.string()).optional().describe('Обязательные критерии'),
        niceToHave: z.array(z.string()).optional().describe('Желательные критерии'),
        dealBreakers: z.array(z.string()).optional().describe('Стоп-факторы'),
    })
    .strict();

/** Входы инструментов: строгие, без `userId` и `threadId` (они берутся из контекста запуска). */
export const InspectSheetInput = z
    .object({ url: z.string().min(1).describe('Ссылка на Google-таблицу') })
    .strict();

export const PreviewSearchInput = z.object({ search: searchParams }).strict();

export const ReadPortraitImageInput = z
    .object({ fileId: z.string().min(1).describe('fileId вложения-изображения') })
    .strict();

export const StartScreeningInput = z
    .object({
        title: z.string().min(1).describe('Короткое название задачи, до 100 символов'),
        search: searchParams,
        criteria,
        // Диапазоны проверяет план отбора (InvalidScreeningPlanError с перечнем нарушений).
        target: z.number().describe('Сколько резюме записать, целое 1..200'),
        maxViewed: z
            .number()
            .optional()
            .describe('Сколько резюме просмотреть самое большее, 1..2000'),
        sheet: sheetTarget,
    })
    .strict();

export const ScreeningStatusInput = z.object({ number }).strict();
export const CancelScreeningInput = z.object({ number }).strict();

export const ExplainResumeInput = z
    .object({
        number,
        resumeUrlOrId: z.string().min(1).describe('Ссылка на резюме hh или его идентификатор'),
    })
    .strict();

type Json = Record<string, unknown>;

/** Проверки схемы остаются на стороне инструмента (строгий zod); модели уходит схема без них. */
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

function loosen(node: unknown): unknown {
    if (Array.isArray(node)) return node.map(loosen);
    if (node === null || typeof node !== 'object') return node;
    const source = node as Json;
    const out: Json = {};
    for (const [key, value] of Object.entries(source)) {
        if (VALIDATION_KEYWORDS.has(key)) continue;
        out[key] =
            key === 'properties'
                ? Object.fromEntries(Object.entries(value as Json).map(([k, v]) => [k, loosen(v)]))
                : loosen(value);
    }
    return out;
}

const jsonSchema = (schema: z.ZodType): Json =>
    loosen(z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' })) as Json;

export const RECRUITING_TOOL_JSON_SCHEMAS = {
    inspect_sheet: jsonSchema(InspectSheetInput),
    preview_search: jsonSchema(PreviewSearchInput),
    read_portrait_image: jsonSchema(ReadPortraitImageInput),
    start_screening: jsonSchema(StartScreeningInput),
    screening_status: jsonSchema(ScreeningStatusInput),
    cancel_screening: jsonSchema(CancelScreeningInput),
    explain_resume: jsonSchema(ExplainResumeInput),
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
