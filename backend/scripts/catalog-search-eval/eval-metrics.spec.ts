import { describe, expect, it } from 'vitest';
import {
    hitAt,
    meanReciprocalRank,
    parseEvalArgs,
    percentile,
    relatedQuestionsSchema,
    summarizeRelated,
    summarizeSteps,
} from './eval-metrics';

describe('hitAt', () => {
    it('доля вопросов, где ожидаемая запись есть в первых k', () => {
        const cases = [
            { ranked: ['a', 'b', 'c'], expected: ['c'] },
            { ranked: ['a', 'b', 'c'], expected: ['x'] },
            { ranked: ['x', 'y', 'a'], expected: ['a', 'b'] },
            { ranked: ['x', 'y', 'z'], expected: ['a'] },
        ];
        expect(hitAt(cases, 3)).toBe(0.5);
        expect(hitAt(cases, 2)).toBe(0);
    });

    it('пустой набор: 0', () => {
        expect(hitAt([], 8)).toBe(0);
    });
});

describe('meanReciprocalRank', () => {
    it('берёт лучший ранг среди ожидаемых; отсутствие даёт 0', () => {
        const cases = [
            { ranked: ['a', 'b'], expected: ['a'] },
            { ranked: ['x', 'a', 'b'], expected: ['b', 'a'] },
            { ranked: ['x'], expected: ['a'] },
        ];
        expect(meanReciprocalRank(cases)).toBeCloseTo((1 + 0.5 + 0) / 3);
    });

    it('пустой набор: 0', () => {
        expect(meanReciprocalRank([])).toBe(0);
    });
});

describe('percentile', () => {
    const values = [50, 10, 40, 20, 30, 60, 70, 80, 90, 100];
    it('метод ближайшего ранга', () => {
        expect(percentile(values, 50)).toBe(50);
        expect(percentile(values, 95)).toBe(100);
    });
    it('не меняет входной массив', () => {
        const copy = [...values];
        percentile(values, 50);
        expect(values).toEqual(copy);
    });
    it('пустой массив: 0; один элемент: он же', () => {
        expect(percentile([], 95)).toBe(0);
        expect(percentile([7], 50)).toBe(7);
    });
});

describe('summarizeSteps', () => {
    it('p50 и p95 по каждому шагу', () => {
        const timings = [1, 2, 3, 4].map((n) => ({
            embeddingMs: n,
            facetsMs: n * 2,
            sqlMs: n * 3,
            rerankMs: n * 4,
            totalMs: n * 10,
        }));
        const summary = summarizeSteps(timings);
        expect(summary.embedding).toEqual({ p50: 2, p95: 4 });
        expect(summary.sql).toEqual({ p50: 6, p95: 12 });
        expect(summary.total).toEqual({ p50: 20, p95: 40 });
        expect(Object.keys(summary)).toEqual(['embedding', 'facets', 'sql', 'rerank', 'total']);
    });
});

describe('parseEvalArgs', () => {
    it('без флагов: реранкинг включён, модель по умолчанию, все вопросы', () => {
        expect(parseEvalArgs([])).toEqual({
            rerank: true,
            rerankModel: undefined,
            only: undefined,
            related: false,
            help: false,
        });
    });

    it('разбирает --rerank-model, --no-rerank, --only', () => {
        expect(parseEvalArgs(['--rerank-model', 'x/y']).rerankModel).toBe('x/y');
        expect(parseEvalArgs(['--no-rerank']).rerank).toBe(false);
        expect(parseEvalArgs(['--only', '5']).only).toBe(5);
        expect(parseEvalArgs(['--help']).help).toBe(true);
        expect(parseEvalArgs(['--related']).related).toBe(true);
    });

    it('неизвестный флаг: ошибка со списком допустимых', () => {
        expect(() => parseEvalArgs(['--force'])).toThrow(/--force.*--rerank-model/);
    });

    it('--rerank-model без значения, --only не число и несовместимое сочетание: ошибка', () => {
        expect(() => parseEvalArgs(['--rerank-model'])).toThrow(/--rerank-model/);
        expect(() => parseEvalArgs(['--only', 'abc'])).toThrow(/--only/);
        expect(() => parseEvalArgs(['--only', '0'])).toThrow(/--only/);
        expect(() => parseEvalArgs(['--no-rerank', '--rerank-model', 'x/y'])).toThrow(/несовместим/);
        expect(() => parseEvalArgs(['--related', '--no-rerank'])).toThrow(/--related/);
    });
});

describe('summarizeRelated', () => {
    const rows = [
        { id: 'r1', expectRelated: true, scores: [0.9, 0.5, 0.1] },
        { id: 'r2', expectRelated: true, scores: [0.35] },
        { id: 'r3', expectRelated: false, scores: [0.4, 0.2] },
        { id: 'r4', expectRelated: false, scores: [] },
    ];

    it('по каждому порогу: сколько курсов проходит, у скольких вопросов блок есть и сколько ложных', () => {
        const [low, high] = summarizeRelated(rows, [0.3, 0.6]);
        expect(low).toEqual({
            threshold: 0.3,
            avgCourses: (2 + 1 + 1 + 0) / 4,
            withBlock: 3,
            expectedCovered: 2,
            falseBlocks: 1,
        });
        expect(high).toEqual({
            threshold: 0.6,
            avgCourses: 0.25,
            withBlock: 1,
            expectedCovered: 1,
            falseBlocks: 0,
        });
    });

    it('порог включительный (как в RelatedCoursesFinder: score >= minScore)', () => {
        expect(summarizeRelated([{ id: 'a', expectRelated: true, scores: [0.5] }], [0.5])[0].withBlock).toBe(1);
    });

    it('пустой набор: нули', () => {
        expect(summarizeRelated([], [0.3])[0]).toMatchObject({ avgCourses: 0, withBlock: 0 });
    });
});

describe('relatedQuestionsSchema', () => {
    it('требует ровно 12 вопросов с уникальными id', async () => {
        const { readFile } = await import('node:fs/promises');
        const { resolve } = await import('node:path');
        const raw = JSON.parse(await readFile(resolve(__dirname, 'related-questions.json'), 'utf8')) as unknown;
        const parsed = relatedQuestionsSchema.safeParse(raw);
        expect(parsed.success).toBe(true);
        expect(parsed.success && parsed.data).toHaveLength(12);
    });

    it('отклоняет набор не из 12 вопросов', () => {
        expect(relatedQuestionsSchema.safeParse([{ id: 'a', question: 'q', query: 'x', level: ['БАК'], expectRelated: true }]).success).toBe(false);
    });
});
