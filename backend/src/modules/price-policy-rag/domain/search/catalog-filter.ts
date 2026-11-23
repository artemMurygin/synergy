import type { FormatGroup } from './format-groups';

export type CatalogKind = 'program' | 'course' | 'any';

/** Фильтры в том виде, как их задаёт инструмент (camelCase). Пустой массив = фильтр не задан. */
export interface CatalogFilterInput {
    readonly formatGroup?: readonly FormatGroup[];
    readonly organisation?: readonly string[];
    readonly priceMax?: number;
    readonly level?: readonly string[];
    readonly admissionBase?: readonly string[];
    readonly governmentSupport?: boolean;
    readonly courseKind?: readonly string[];
}

export interface EntityFilters {
    readonly organisation: readonly string[] | undefined;
    readonly level: readonly string[] | undefined;
    readonly governmentSupport: boolean | undefined;
    readonly courseKind: readonly string[] | undefined;
}

export interface VariantFilters {
    readonly formatGroup: readonly FormatGroup[] | undefined;
    readonly admissionBase: readonly string[] | undefined;
    readonly priceMax: number | undefined;
}

export interface SkippedKind {
    readonly kind: 'program' | 'course';
    readonly filter: string;
}

/** Нарушение согласованности запроса поиска; текст предназначен модели агента. */
export class CatalogFilterError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'CatalogFilterError';
    }
}

function nonEmpty<T>(values: readonly T[] | undefined): readonly T[] | undefined {
    return values === undefined || values.length === 0 ? undefined : values;
}

/**
 * Фильтры поиска (D6): уровень сущности и уровень варианта, совместимость с типом записи.
 * Значения внутри фильтра - ИЛИ, разные фильтры - И; фильтры варианта выполняются одним вариантом.
 */
export class CatalogFilter {
    private constructor(
        /** Эффективный тип поиска. */
        readonly kind: CatalogKind,
        readonly entity: EntityFilters,
        readonly variant: VariantFilters,
        /** Тип, который не искался из-за фильтра чужого типа (только при kind=any). */
        readonly skippedKind: SkippedKind | null,
    ) {}

    get hasFilters(): boolean {
        const { entity, variant } = this;
        return (
            entity.organisation !== undefined ||
            entity.level !== undefined ||
            entity.governmentSupport !== undefined ||
            entity.courseKind !== undefined ||
            variant.formatGroup !== undefined ||
            variant.admissionBase !== undefined ||
            variant.priceMax !== undefined
        );
    }

    static create(kind: CatalogKind, filters: CatalogFilterInput, query?: string): CatalogFilter {
        const entity: EntityFilters = {
            organisation: nonEmpty(filters.organisation),
            level: nonEmpty(filters.level),
            governmentSupport: filters.governmentSupport,
            courseKind: nonEmpty(filters.courseKind),
        };
        const variant: VariantFilters = {
            formatGroup: nonEmpty(filters.formatGroup),
            admissionBase: nonEmpty(filters.admissionBase),
            priceMax: filters.priceMax,
        };

        const programOnly: string[] = [];
        if (entity.level !== undefined) programOnly.push('level');
        if (variant.admissionBase !== undefined) programOnly.push('admission_base');
        if (entity.governmentSupport !== undefined) programOnly.push('government_support');
        const courseOnly: string[] = [];
        if (entity.courseKind !== undefined) courseOnly.push('course_kind');

        const result = new CatalogFilter(kind, entity, variant, null);
        if (!result.hasFilters && (query === undefined || query.trim() === '')) {
            throw new CatalogFilterError('нужен запрос или фильтр');
        }

        if (programOnly.length > 0 && courseOnly.length > 0) {
            throw new CatalogFilterError(
                `фильтры программ (${programOnly.join(', ')}) и курсов (${courseOnly.join(', ')}) нельзя задавать вместе: ищите отдельно программы и курсы`,
            );
        }
        if (kind === 'course' && programOnly.length > 0) {
            throw new CatalogFilterError(
                `фильтр ${programOnly.join(', ')} относится только к программам, а kind=course`,
            );
        }
        if (kind === 'program' && courseOnly.length > 0) {
            throw new CatalogFilterError(
                `фильтр ${courseOnly.join(', ')} относится только к курсам, а kind=program`,
            );
        }
        if (kind === 'any' && programOnly.length > 0) {
            return new CatalogFilter('program', entity, variant, {
                kind: 'course',
                filter: programOnly[0],
            });
        }
        if (kind === 'any' && courseOnly.length > 0) {
            return new CatalogFilter('course', entity, variant, {
                kind: 'program',
                filter: courseOnly[0],
            });
        }
        return result;
    }
}
