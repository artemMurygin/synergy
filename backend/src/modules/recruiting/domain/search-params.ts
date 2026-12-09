import { InvalidSearchParamsError } from './errors';

export const SEARCH_PARAM_KEYS = [
    'text',
    'area',
    'experience',
    'salary_from',
    'salary_to',
    'currency',
    'age_from',
    'age_to',
    'gender',
    'education_level',
    'employment',
    'schedule',
    'period',
    'order_by',
    'label',
    'professional_role',
    'relocation',
    'citizenship',
    'job_search_status',
] as const;

export type SearchParamKey = (typeof SEARCH_PARAM_KEYS)[number];
export type SearchParamValue = string | number | boolean | (string | number)[];

const ALLOWED_KEYS: ReadonlySet<string> = new Set(SEARCH_PARAM_KEYS);

export class SearchParams {
    private constructor(private readonly params: Readonly<Record<string, SearchParamValue>>) {}

    static create(input: Record<string, unknown>): SearchParams {
        const unknownKeys = Object.keys(input).filter((key) => !ALLOWED_KEYS.has(key));
        if (unknownKeys.length > 0) {
            throw new InvalidSearchParamsError(
                `Недопустимые параметры поиска: ${unknownKeys.join(', ')}. Допустимые: ${SEARCH_PARAM_KEYS.join(', ')}`,
            );
        }
        const params: Record<string, SearchParamValue> = {};
        for (const [key, value] of Object.entries(input)) {
            if (!isSearchParamValue(value)) {
                throw new InvalidSearchParamsError(
                    `Параметр ${key} должен быть строкой, числом, флагом или списком`,
                );
            }
            params[key] = value;
        }
        return new SearchParams(Object.freeze(params));
    }

    toRecord(): Record<string, SearchParamValue> {
        return { ...this.params };
    }
}

function isSearchParamValue(value: unknown): value is SearchParamValue {
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean')
        return true;
    return (
        Array.isArray(value) &&
        value.every((entry) => typeof entry === 'string' || typeof entry === 'number')
    );
}
