import type { CatalogFilter } from './catalog-filter';

/** Коды уровней высшего образования: бакалавриат, специалитет, магистратура, аспирантура, ординатура. */
export const HIGHER_EDUCATION_LEVELS: readonly string[] = ['БАК', 'СПЦ', 'МАГ', 'АСП', 'ОРД'];

const isHigher = (code: string): boolean => HIGHER_EDUCATION_LEVELS.includes(code);

/**
 * Запрос о высшем образовании (D8): фильтр уровня содержит уровень ВО; либо уровень не задан,
 * kind не course и среди найденных программ есть такой уровень.
 */
export function isHigherEducationRequest(
    filter: CatalogFilter,
    programLevels: readonly string[],
): boolean {
    if (filter.kind === 'course') return false;
    const requested = filter.entity.level;
    if (requested !== undefined) return requested.some(isHigher);
    return programLevels.some(isHigher);
}
