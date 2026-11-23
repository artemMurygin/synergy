/** Порог выдачи подсказок ослабления: меньше трёх найденных записей. */
export const RELAX_HINTS_THRESHOLD = 3;

export function shouldIncludeRelaxHints(total: number): boolean {
    return total < RELAX_HINTS_THRESHOLD;
}

/** Подсказки ослабления; ключи - только заданные фильтры (имена как в инструменте). */
export interface RelaxHints {
    /** Сколько записей нашлось бы без фильтра. */
    readonly withoutFilter: Readonly<Record<string, number>>;
    /** Сколько записей отброшено из-за пустого атрибута при этом фильтре. */
    readonly unknownValues: Readonly<Record<string, number>>;
}
