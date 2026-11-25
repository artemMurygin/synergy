import { describe, expect, it } from 'vitest';
import { CRITERIA, CRITERION_KEYS } from './criteria';
import { InvalidEssayCheckResultError } from './errors';
import { EssayRules } from './essay-rules';
import { EssayCheckResult, type EvaluationItem } from './essay-check-result';

const requirement = (): EvaluationItem => ({
    name: 'Требование',
    description: 'Объём',
    comment: 'ok',
    verdict: 'Зачет',
});
const crits = (): EvaluationItem[] =>
    CRITERION_KEYS.map((k) => ({ ...CRITERIA[k], comment: 'ok', verdict: 'Зачет' as const }));

const valid = (): EssayCheckResult => ({
    verdict: 'Зачет',
    wordCount: 358,
    summary: 'Итог.',
    requirement: requirement(),
    criteria: crits(),
    recommendations: ['Совет'],
});

describe('EssayRules.default', () => {
    it('250 / 350 / 0.05', () => {
        expect(EssayRules.default).toEqual({
            minWords: 250,
            recommendedWords: 350,
            errorRate: 0.05,
        });
    });
});

describe('CRITERIA', () => {
    it('К1–К5 с описаниями из spec', () => {
        expect(CRITERION_KEYS.map((k) => CRITERIA[k].name)).toEqual(['К1', 'К2', 'К3', 'К4', 'К5']);
        expect(CRITERIA.k2.description).toBe('Аргументация. Привлечение литературного материала');
        expect(CRITERIA.k5.description).toBe('Грамотность');
    });
});

describe('EssayCheckResult.create', () => {
    it('принимает корректный результат и оставляет у элементов ровно 4 поля', () => {
        const input = valid();
        (input.criteria as unknown as Record<string, unknown>[])[0].extra = 1;
        const result = EssayCheckResult.create(input);
        expect(Object.keys(result.criteria[0])).toEqual([
            'name',
            'description',
            'comment',
            'verdict',
        ]);
        expect(result.criteria).toHaveLength(5);
    });

    it('рекомендаций может не быть', () => {
        const result = EssayCheckResult.create({ ...valid(), recommendations: [] });
        expect(result.recommendations).toEqual([]);
        expect(Object.keys(result.requirement)).toEqual([
            'name',
            'description',
            'comment',
            'verdict',
        ]);
    });

    it('неверное число критериев отклоняется', () => {
        expect(() =>
            EssayCheckResult.create({ ...valid(), criteria: crits().slice(0, 4) }),
        ).toThrow(InvalidEssayCheckResultError);
    });

    it('неверный порядок критериев отклоняется', () => {
        const criteria = crits().reverse();
        expect(() => EssayCheckResult.create({ ...valid(), criteria })).toThrow(
            InvalidEssayCheckResultError,
        );
    });

    it('требование с другим названием отклоняется', () => {
        expect(() =>
            EssayCheckResult.create({
                ...valid(),
                requirement: { ...requirement(), description: 'Самостоятельность' },
            }),
        ).toThrow(InvalidEssayCheckResultError);
    });

    it('больше 5 рекомендаций отклоняется', () => {
        expect(() =>
            EssayCheckResult.create({
                ...valid(),
                recommendations: ['1', '2', '3', '4', '5', '6'],
            }),
        ).toThrow(InvalidEssayCheckResultError);
    });
});
