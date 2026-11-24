import { describe, expect, it } from 'vitest';
import { CRITERIA, CRITERION_KEYS } from './criteria';
import { InvalidEssayCheckResultError } from './errors';
import { EssayRules } from './essay-rules';
import { EssayCheckResult, type EvaluationItem } from './essay-check-result';

const reqs = (v2: EvaluationItem['verdict'] = 'Зачет'): EvaluationItem[] => [
    { name: 'Требование №1', description: 'Объём', comment: 'ok', verdict: 'Зачет' },
    { name: 'Требование №2', description: 'Самостоятельность', comment: 'ok', verdict: v2 },
];
const crits = (): EvaluationItem[] =>
    CRITERION_KEYS.map((k) => ({ ...CRITERIA[k], comment: 'ok', verdict: 'Зачет' as const }));

const valid = (): EssayCheckResult => ({
    verdict: 'Зачет',
    wordCount: 358,
    summary: 'Итог.',
    requirements: reqs(),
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

    it('«Не проверялось» у требования №2 допустимо, рекомендаций может не быть', () => {
        const result = EssayCheckResult.create({
            ...valid(),
            requirements: reqs('Не проверялось'),
            recommendations: [],
        });
        expect(result.requirements[1].verdict).toBe('Не проверялось');
    });

    it('«Не проверялось» у требования №1 отклоняется', () => {
        const requirements = reqs();
        requirements[0] = { ...requirements[0], verdict: 'Не проверялось' };
        expect(() => EssayCheckResult.create({ ...valid(), requirements })).toThrow(
            InvalidEssayCheckResultError,
        );
    });

    it('«Не проверялось» у критерия отклоняется', () => {
        const criteria = crits();
        criteria[2] = { ...criteria[2], verdict: 'Не проверялось' };
        expect(() => EssayCheckResult.create({ ...valid(), criteria })).toThrow(
            InvalidEssayCheckResultError,
        );
    });

    it('неверное число требований или критериев отклоняется', () => {
        expect(() =>
            EssayCheckResult.create({ ...valid(), requirements: reqs().slice(0, 1) }),
        ).toThrow(InvalidEssayCheckResultError);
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

    it('неверный порядок требований отклоняется', () => {
        expect(() =>
            EssayCheckResult.create({ ...valid(), requirements: reqs().reverse() }),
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
