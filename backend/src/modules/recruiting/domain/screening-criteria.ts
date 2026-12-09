import { InvalidScreeningCriteriaError } from './errors';

export const CRITERION_MAX_LENGTH = 300;

export interface ScreeningCriteriaInput {
    mustHave?: string[];
    niceToHave?: string[];
    dealBreakers?: string[];
}

export class ScreeningCriteria {
    private constructor(
        readonly mustHave: readonly string[],
        readonly niceToHave: readonly string[],
        readonly dealBreakers: readonly string[],
    ) {}

    static create(input: ScreeningCriteriaInput): ScreeningCriteria {
        const mustHave = normalize('mustHave', input.mustHave);
        const niceToHave = normalize('niceToHave', input.niceToHave);
        const dealBreakers = normalize('dealBreakers', input.dealBreakers);
        if (mustHave.length === 0 && niceToHave.length === 0) {
            throw new InvalidScreeningCriteriaError(
                'Нужен хотя бы один обязательный или желательный критерий',
            );
        }
        return new ScreeningCriteria(
            Object.freeze(mustHave),
            Object.freeze(niceToHave),
            Object.freeze(dealBreakers),
        );
    }
}

function normalize(group: string, items: string[] | undefined): string[] {
    return (items ?? []).map((item) => {
        const trimmed = item.trim();
        if (trimmed.length === 0) {
            throw new InvalidScreeningCriteriaError(
                `Пункт критериев ${group} не может быть пустым`,
            );
        }
        if (trimmed.length > CRITERION_MAX_LENGTH) {
            throw new InvalidScreeningCriteriaError(
                `Пункт критериев ${group} длиннее ${String(CRITERION_MAX_LENGTH)} символов`,
            );
        }
        return trimmed;
    });
}
