import type { CatalogFilter } from './catalog-filter';

/**
 * Запрос о программах (D8): искали программы (kind=program или задан уровень) либо программы
 * нашлись. При kind=course подходящие курсы не нужны: курсы и есть выдача.
 */
export function isProgramRequest(filter: CatalogFilter, programsFound: boolean): boolean {
    if (filter.kind === 'course') return false;
    return isExplicitProgramRequest(filter) || programsFound;
}

/** Запрос о программах виден до поиска. */
export function isExplicitProgramRequest(filter: CatalogFilter): boolean {
    return (
        filter.kind === 'program' || (filter.kind !== 'course' && filter.entity.level !== undefined)
    );
}
