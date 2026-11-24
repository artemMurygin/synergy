export type CriterionKey = 'k1' | 'k2' | 'k3' | 'k4' | 'k5';

export interface Criterion {
    readonly name: string;
    readonly description: string;
}

/** K1..K5 in the order of the spec. */
export const CRITERIA: Readonly<Record<CriterionKey, Criterion>> = {
    k1: { name: 'К1', description: 'Соответствие теме' },
    k2: { name: 'К2', description: 'Аргументация. Привлечение литературного материала' },
    k3: { name: 'К3', description: 'Композиция и логика рассуждения' },
    k4: { name: 'К4', description: 'Качество письменной речи' },
    k5: { name: 'К5', description: 'Грамотность' },
};

export const CRITERION_KEYS: readonly CriterionKey[] = ['k1', 'k2', 'k3', 'k4', 'k5'];
