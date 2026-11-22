import { z } from 'zod';
import { ArgumentInvalidError } from '../../../../shared/errors';
import { AggregationSpec } from '../../domain/analytics/aggregation-spec.value-object';
import type { ResolveCallFilterInput } from '../../application/analytics/resolve-call-filter.use-case';
import { CallSectionsSpec } from '../../domain/analytics/call-sections-spec.value-object';
import {
    CALL_SECTIONS,
    TRANSCRIPT_MAX_WINDOW,
    TRANSCRIPT_MODES,
} from '../../domain/analytics/call-sections-spec.value-object';
import { CALL_FILTER_MAX_ARRAY } from '../../domain/analytics/call-filter.value-object';
import { DIMENSIONS, MEASURES } from '../../domain/analytics/dimensions';
import {
    AGGREGATION_MAX_GROUP_BY,
    AGGREGATION_MAX_LIMIT,
} from '../../domain/analytics/aggregation-spec.value-object';
import {
    SEARCH_INCLUDES,
    SEARCH_MAX_LIMIT,
    SEARCH_SORT_FIELDS,
    SearchSpec,
} from '../../domain/analytics/search-spec.value-object';

const MAX_ARRAY = CALL_FILTER_MAX_ARRAY;
const ID_MAX = 100;
const NAME_MAX = 200;
const QUERY_MAX = 300;
const MSK_OFFSET = '+03:00';

export const LOOKUP_KINDS = [
    'employee',
    'department',
    'project',
    'metric',
    'metric_group',
    'tag',
    'summary_type',
    'field',
] as const;

const id = z.string().min(1).max(ID_MAX);
/** Числовой id справочника из vocal_ai_lookup: в SQL приводится к bigint. */
const numericId = z
    .string()
    .regex(/^\d{1,18}$/, 'ожидается числовой id из vocal_ai_lookup (не название и не код)');
const name = z.string().min(1).max(NAME_MAX);
const list = <T extends z.ZodType>(item: T): z.ZodArray<T> => z.array(item).max(MAX_ARRAY);

const ISO_DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const ISO_DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})?$/;

/** Дата `YYYY-MM-DD` (границы по Europe/Moscow) или дата-время ISO 8601. */
const isoDate = z
    .string()
    .max(40)
    .refine(
        (value) =>
            (ISO_DATE_ONLY.test(value) || ISO_DATE_TIME.test(value)) &&
            !Number.isNaN(parseMoment(value, 'from').getTime()),
        {
            message:
                'нужна дата YYYY-MM-DD (по Москве) или дата-время ISO 8601, например 2026-02-01',
        },
    );

/** Дата-время без смещения трактуется по Москве; `to` в виде даты включает весь этот день. */
function parseMoment(value: string, edge: 'from' | 'to'): Date {
    if (ISO_DATE_ONLY.test(value)) {
        const start = new Date(`${value}T00:00:00${MSK_OFFSET}`);
        if (edge === 'to' && !Number.isNaN(start.getTime())) {
            return new Date(start.getTime() + 24 * 60 * 60 * 1000);
        }
        return start;
    }
    const hasZone = /(Z|[+-]\d{2}:\d{2})$/.test(value);
    return new Date(hasZone ? value : `${value}${MSK_OFFSET}`);
}

const range = z.strictObject({ min: z.number().optional(), max: z.number().optional() });

export const CallFilterInput = z.strictObject({
    projectIds: list(id).optional(),
    employees: list(name).optional(),
    departments: list(name).optional(),
    period: z
        .strictObject({
            from: isoDate.optional(),
            to: isoDate.optional(),
            by: z.enum(['created', 'completed', 'scored']).optional(),
        })
        .optional(),
    callTypes: list(name).optional(),
    durationSeconds: range.optional(),
    scorePercent: range.optional(),
    score: range.optional(),
    problem: z.boolean().optional(),
    metrics: list(
        z.strictObject({
            metricId: numericId,
            scorePercent: range.optional(),
            score: range.optional(),
            status: z.enum(['failed', 'passed', 'exception']).optional(),
        }),
    ).optional(),
    metricGroups: list(z.strictObject({ groupId: numericId, scorePercent: range })).optional(),
    tags: z
        .strictObject({
            anyOf: list(numericId).optional(),
            allOf: list(numericId).optional(),
            noneOf: list(numericId).optional(),
        })
        .optional(),
    fields: z
        .strictObject({
            field1: list(name).optional(),
            field2: list(name).optional(),
            field3: list(name).optional(),
            field4: list(name).optional(),
            field5: list(name).optional(),
            field6: list(name).optional(),
            fieldAi: list(name).optional(),
        })
        .optional(),
    hasTranscript: z.boolean().optional(),
    text: z
        .strictObject({
            query: z.string().min(1).max(QUERY_MAX),
            in: z
                .array(z.enum(['summaries', 'metric_reasons', 'transcript']))
                .min(1)
                .max(3),
            summaryTypeIds: list(numericId).optional(),
        })
        .optional(),
});
export type CallFilterInputValue = z.infer<typeof CallFilterInput>;

export const LookupInput = z.strictObject({
    kind: z.enum(LOOKUP_KINDS),
    query: z.string().max(NAME_MAX),
    projectId: id.optional(),
});

const sortDir = z.enum(['asc', 'desc']);

export const AggregateInput = z.strictObject({
    filter: CallFilterInput.optional(),
    groupBy: z.array(z.enum(DIMENSIONS)).max(AGGREGATION_MAX_GROUP_BY).optional(),
    measures: z.array(z.enum(MEASURES)).max(MEASURES.length).optional(),
    metricId: numericId.optional(),
    tagId: numericId.optional(),
    having: list(
        z.strictObject({
            measure: z.enum(MEASURES),
            min: z.number().optional(),
            max: z.number().optional(),
        }),
    ).optional(),
    sort: z.strictObject({ by: z.enum(MEASURES), dir: sortDir }).optional(),
    limit: z.number().int().min(1).max(AGGREGATION_MAX_LIMIT).optional(),
    minCalls: z.number().int().min(0).optional(),
});

export const SearchCallsInput = z.strictObject({
    filter: CallFilterInput.optional(),
    include: z.array(z.enum(SEARCH_INCLUDES)).max(SEARCH_INCLUDES.length).optional(),
    sort: z.strictObject({ by: z.enum(SEARCH_SORT_FIELDS), dir: sortDir }).optional(),
    limit: z.number().int().min(1).max(SEARCH_MAX_LIMIT).optional(),
    offset: z.number().int().min(0).optional(),
});

export const GetCallInput = z.strictObject({
    callId: z.number().int().positive(),
    sections: z.array(z.enum(CALL_SECTIONS)).max(CALL_SECTIONS.length).optional(),
    transcript: z
        .strictObject({
            mode: z.enum(TRANSCRIPT_MODES).optional(),
            metricId: numericId.optional(),
            query: z.string().min(1).max(QUERY_MAX).optional(),
            window: z.number().int().min(0).max(TRANSCRIPT_MAX_WINDOW).optional(),
        })
        .optional(),
});

/** Фильтр агента -> вход `ResolveCallFilterUseCase` (даты в `Date`, лишних ключей нет). */
export function toResolveInput(filter: CallFilterInputValue | undefined): ResolveCallFilterInput {
    if (filter === undefined) return {};
    const { period, tags, text, ...rest } = filter;
    const out: ResolveCallFilterInput = { ...stripUndefined(rest) };
    if (period !== undefined) {
        out.period = {
            ...(period.from === undefined ? {} : { from: parseMoment(period.from, 'from') }),
            ...(period.to === undefined ? {} : { to: parseMoment(period.to, 'to') }),
            ...(period.by === undefined ? {} : { by: period.by }),
        };
    }
    if (tags !== undefined) out.tags = stripUndefined(tags);
    if (text !== undefined) out.text = stripUndefined(text);
    return out;
}

function stripUndefined<T extends object>(value: T): T {
    return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as T;
}

export function toAggregationSpec(input: z.infer<typeof AggregateInput>): AggregationSpec {
    return AggregationSpec.create(
        stripUndefined({
            groupBy: input.groupBy,
            measures: input.measures,
            metricId: input.metricId,
            tagId: input.tagId,
            having: input.having?.map((h) => stripUndefined(h)),
            sort: input.sort,
            limit: input.limit,
            minCalls: input.minCalls,
        }),
    );
}

export function toSearchSpec(input: z.infer<typeof SearchCallsInput>): SearchSpec {
    return SearchSpec.create(
        stripUndefined({
            include: input.include,
            sort: input.sort,
            limit: input.limit,
            offset: input.offset,
        }),
    );
}

export function toSectionsSpec(input: z.infer<typeof GetCallInput>): CallSectionsSpec {
    return CallSectionsSpec.create(
        stripUndefined({
            sections: input.sections,
            transcript:
                input.transcript === undefined ? undefined : stripUndefined(input.transcript),
        }),
    );
}

/** Ключи объекта-схемы по пути (для подсказки «допустимые поля»). */
function allowedKeysAt(schema: z.ZodType, path: readonly PropertyKey[]): string[] | null {
    let current: unknown = schema;
    const unwrap = (s: unknown): unknown => {
        let node = s as { unwrap?: () => unknown; element?: unknown; shape?: unknown };
        while (typeof node.unwrap === 'function' && node.shape === undefined) {
            node = node.unwrap() as typeof node;
        }
        return node;
    };
    for (const segment of path) {
        const node = unwrap(current) as { element?: unknown; shape?: Record<string, unknown> };
        if (typeof segment === 'number') current = node.element;
        else current = node.shape?.[String(segment)];
        if (current === undefined) return null;
    }
    const node = unwrap(current) as { shape?: Record<string, unknown> };
    return node.shape ? Object.keys(node.shape) : null;
}

const pathLabel = (path: readonly PropertyKey[]): string =>
    path.length === 0 ? 'входные данные' : path.map(String).join('.');

/** Ошибка валидации zod -> читаемый текст для модели: поле, что не так, что допустимо. */
export function formatValidationError(error: z.ZodError, schema: z.ZodType): string {
    const lines = error.issues.map((issue) => {
        const where = pathLabel(issue.path);
        switch (issue.code) {
            case 'unrecognized_keys': {
                const allowed = allowedKeysAt(schema, issue.path);
                const hint = allowed ? ` Допустимые поля: ${allowed.join(', ')}.` : '';
                return `${where}: лишнее поле ${issue.keys.map((k) => `«${k}»`).join(', ')}.${hint}`;
            }
            case 'invalid_value':
                return `${where}: недопустимое значение. Допустимо: ${issue.values.map(String).join(', ')}.`;
            case 'invalid_type':
                return `${where}: ожидался тип ${issue.expected}.`;
            case 'too_big':
                return `${where}: слишком большое значение или длина, максимум ${String(issue.maximum)}.`;
            case 'too_small':
                return `${where}: слишком маленькое значение или длина, минимум ${String(issue.minimum)}.`;
            case 'custom':
            case 'invalid_format':
            case 'invalid_union':
            case 'invalid_key':
            case 'invalid_element':
            case 'not_multiple_of':
                return `${where}: ${issue.message}.`;
        }
    });
    return `Некорректный вход тула. ${lines.join(' ')}`;
}

/** Человекочитаемая ошибка домена (в т.ч. «Неподходящий показатель»); иные ошибки не глотаются. */
export function describeDomainError(error: unknown): string | null {
    if (error instanceof ArgumentInvalidError) return error.message;
    return null;
}
