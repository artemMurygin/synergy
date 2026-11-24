import { z } from 'zod';
import { CATALOG_DICTIONARY_CODES } from '../../domain/catalog-dictionary-codes';
import { CatalogIdFormatError } from '../../domain/catalog-id';
import {
    COURSE_DETAILS_SECTIONS,
    PROGRAM_DETAILS_SECTIONS,
    type DetailsSection,
} from '../../domain/details/details-sections';
import {
    CatalogIdEntityMismatchError,
    DetailsAllMultipleIdsError,
    InvalidDetailsSectionError,
} from '../../domain/errors';
import { CatalogFilterError } from '../../domain/search/catalog-filter';
import { FORMAT_GROUP_CODES } from '../../domain/search/format-groups';
import type { SearchCatalogInput } from '../../application/use-cases/search-catalog.use-case';

const QUERY_MAX = 500;
const ORGANISATION_MAX = 200;
const ORGANISATIONS_MAX_ITEMS = 10;
export const SEARCH_LIMIT_DEFAULT = 8;
export const SEARCH_LIMIT_MAX = 20;
export const DETAILS_IDS_MAX = 5;
export const DETAILS_FIELDS_MAX = 10;

const SEARCH_KINDS = ['program', 'course', 'any'] as const;
const SEARCH_SORTS = ['relevance', 'price_asc', 'title'] as const;

const ALL_DETAILS_SECTIONS = [
    ...new Set<DetailsSection>([...PROGRAM_DETAILS_SECTIONS, ...COURSE_DETAILS_SECTIONS]),
] as [DetailsSection, ...DetailsSection[]];

const list = <T extends z.ZodType>(item: T): z.ZodArray<T> =>
    z.array(item).max(ORGANISATIONS_MAX_ITEMS);

const filters = z.strictObject({
    format_group: list(z.enum(FORMAT_GROUP_CODES)).optional(),
    organisation: list(z.string().min(1).max(ORGANISATION_MAX)).optional(),
    price_max: z.number().positive().optional(),
    level: list(z.enum(CATALOG_DICTIONARY_CODES.programLevels)).optional(),
    admission_base: list(z.enum(CATALOG_DICTIONARY_CODES.admissionBases)).optional(),
    government_support: z.boolean().optional(),
    course_kind: list(z.enum(CATALOG_DICTIONARY_CODES.courseKinds)).optional(),
});

/** Вход инструмента search_catalog. */
export const SearchCatalogToolInput = z.strictObject({
    query: z.string().max(QUERY_MAX).optional(),
    kind: z.enum(SEARCH_KINDS).default('any'),
    filters: filters.optional(),
    sort: z.enum(SEARCH_SORTS).optional(),
    limit: z.number().int().min(1).max(SEARCH_LIMIT_MAX).default(SEARCH_LIMIT_DEFAULT),
});

/** Вход инструмента get_details. */
export const GetDetailsToolInput = z.strictObject({
    entity: z.enum(['program', 'course']),
    ids: z.array(z.string().min(1).max(40)).min(1).max(DETAILS_IDS_MAX),
    fields: z.union([
        z.literal('all'),
        z.array(z.enum(ALL_DETAILS_SECTIONS)).min(1).max(DETAILS_FIELDS_MAX),
    ]),
});

export type SearchCatalogToolInputType = z.infer<typeof SearchCatalogToolInput>;
export type GetDetailsToolInputType = z.infer<typeof GetDetailsToolInput>;

/** snake_case вход инструмента -> вход use case; без query сортировка по умолчанию - по цене. */
export function toSearchCatalogInput(input: SearchCatalogToolInputType): SearchCatalogInput {
    const f = input.filters ?? {};
    const query = input.query?.trim();
    const hasQuery = query !== undefined && query !== '';
    return {
        ...(hasQuery ? { query } : {}),
        kind: input.kind,
        filters: {
            ...(f.format_group ? { formatGroup: f.format_group } : {}),
            ...(f.organisation ? { organisation: f.organisation } : {}),
            ...(f.price_max === undefined ? {} : { priceMax: f.price_max }),
            ...(f.level ? { level: f.level } : {}),
            ...(f.admission_base ? { admissionBase: f.admission_base } : {}),
            ...(f.government_support === undefined
                ? {}
                : { governmentSupport: f.government_support }),
            ...(f.course_kind ? { courseKind: f.course_kind } : {}),
        },
        sort: input.sort ?? (hasQuery ? 'relevance' : 'price_asc'),
        limit: input.limit,
    };
}

type Json = Record<string, unknown>;

/** Ключевые слова JSON Schema, на которых langchain бросил бы исключение до вызова инструмента. */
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
        if (VALIDATION_KEYWORDS.has(key) || key === 'enum' || key === 'const') continue;
        out[key] =
            key === 'properties'
                ? Object.fromEntries(Object.entries(value as Json).map(([k, v]) => [k, loosen(v)]))
                : loosen(value);
    }
    const allowedValues: unknown[] | undefined = Array.isArray(source.enum)
        ? source.enum
        : 'const' in source
          ? [source.const]
          : undefined;
    if (allowedValues) {
        const hint = `Допустимо: ${allowedValues.map(String).join(', ')}`;
        out.description =
            typeof out.description === 'string' ? `${out.description}. ${hint}` : hint;
    }
    return out;
}

/**
 * JSON Schema для модели без жёстких ограничений: ошибки входа инструмент возвращает текстом
 * сам (zod strict внутри), а допустимые значения остаются в описании полей.
 */
export function toModelJsonSchema(schema: z.ZodType): Json {
    return loosen(z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' })) as Json;
}

function allowedKeysAt(schema: z.ZodType, path: readonly PropertyKey[]): string[] | null {
    interface Node {
        unwrap?: () => unknown;
        element?: unknown;
        shape?: Record<string, unknown>;
    }
    const unwrap = (s: unknown): Node => {
        let node = s as Node;
        while (typeof node.unwrap === 'function' && node.shape === undefined) {
            node = node.unwrap() as Node;
        }
        return node;
    };
    let current: unknown = schema;
    for (const segment of path) {
        const node = unwrap(current);
        current = typeof segment === 'number' ? node.element : node.shape?.[String(segment)];
        if (current === undefined) return null;
    }
    const node = unwrap(current);
    return node.shape ? Object.keys(node.shape) : null;
}

const pathLabel = (path: readonly PropertyKey[]): string =>
    path.length === 0 ? 'входные данные' : path.map(String).join('.');

/** Ошибка zod -> текст для модели: поле, что не так, что допустимо. */
export function formatValidationError(error: z.ZodError, schema: z.ZodType): string {
    const describe = (issue: z.core.$ZodIssue, base: readonly PropertyKey[]): string => {
        const path = [...base, ...issue.path];
        const where = pathLabel(path);
        switch (issue.code) {
            case 'unrecognized_keys': {
                const allowed = allowedKeysAt(schema, path);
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
            case 'invalid_union':
                return issue.errors
                    .flat()
                    .map((nested) => describe(nested, path))
                    .join(' ');
            case 'custom':
            case 'invalid_element':
            case 'invalid_format':
            case 'invalid_key':
            case 'not_multiple_of':
                return `${where}: ${issue.message}.`;
        }
    };
    const lines = error.issues.map((issue) => describe(issue, []));
    return `Неверный вход инструмента. ${lines.join(' ')}`;
}

/** Доменная ошибка -> текст для модели; неизвестную ошибку не поглощаем (null). */
export function describeDomainError(error: unknown): string | null {
    if (
        error instanceof CatalogFilterError ||
        error instanceof InvalidDetailsSectionError ||
        error instanceof DetailsAllMultipleIdsError ||
        error instanceof CatalogIdFormatError ||
        error instanceof CatalogIdEntityMismatchError
    ) {
        return error.message;
    }
    return null;
}
