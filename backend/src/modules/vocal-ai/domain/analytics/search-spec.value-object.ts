import { ArgumentInvalidError } from '../../../../shared/errors';

export const SEARCH_INCLUDES = ['tags', 'metrics', 'groups', 'summaries'] as const;
export type SearchInclude = (typeof SEARCH_INCLUDES)[number];
export const SEARCH_SORT_FIELDS = ['date', 'score'] as const;
export type SearchSortField = (typeof SEARCH_SORT_FIELDS)[number];
export const SEARCH_DEFAULT_LIMIT = 20;
export const SEARCH_MAX_LIMIT = 100;

export interface SearchSort {
    by: SearchSortField;
    dir: 'asc' | 'desc';
}
export interface SearchSpecProps {
    include?: SearchInclude[];
    sort?: SearchSort;
    limit?: number;
    offset?: number;
}

/** Параметры поиска звонков: состав полей, сортировка, страница. */
export class SearchSpec {
    readonly include: readonly SearchInclude[];
    readonly sort: SearchSort;
    readonly limit: number;
    readonly offset: number;

    private constructor(props: SearchSpecProps) {
        this.include = [...new Set(props.include ?? [])];
        this.sort = props.sort ? { ...props.sort } : { by: 'date', dir: 'desc' };
        this.limit = props.limit ?? SEARCH_DEFAULT_LIMIT;
        this.offset = props.offset ?? 0;
        Object.freeze(this);
    }

    static create(props: SearchSpecProps): SearchSpec {
        for (const i of props.include ?? []) {
            if (!(SEARCH_INCLUDES as readonly string[]).includes(i)) {
                throw new ArgumentInvalidError(
                    `include: неизвестный раздел ${i}, допустимы ${SEARCH_INCLUDES.join(', ')}`,
                );
            }
        }
        if (props.sort) {
            if (!(SEARCH_SORT_FIELDS as readonly string[]).includes(props.sort.by)) {
                throw new ArgumentInvalidError(
                    `sort.by: допустимы ${SEARCH_SORT_FIELDS.join(', ')}, получено ${props.sort.by}`,
                );
            }
            const direction: string = props.sort.dir;
            if (direction !== 'asc' && direction !== 'desc') {
                throw new ArgumentInvalidError('sort.dir: допустимы asc, desc');
            }
        }
        if (
            props.limit !== undefined &&
            (!Number.isInteger(props.limit) || props.limit < 1 || props.limit > SEARCH_MAX_LIMIT)
        ) {
            throw new ArgumentInvalidError(
                `limit: целое от 1 до ${String(SEARCH_MAX_LIMIT)}, получено ${String(props.limit)}`,
            );
        }
        if (props.offset !== undefined && (!Number.isInteger(props.offset) || props.offset < 0)) {
            throw new ArgumentInvalidError(`offset: целое >= 0, получено ${String(props.offset)}`);
        }
        return new SearchSpec(props);
    }
}
