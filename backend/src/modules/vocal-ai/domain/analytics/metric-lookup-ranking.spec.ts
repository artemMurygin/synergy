import { describe, expect, it } from 'vitest';
import type { MetricCandidate } from './analytics-results';
import { rankMetricCandidates } from './metric-lookup-ranking';

const c = (metricId: string, title: string, scores: number, projectId = 'p1'): MetricCandidate => ({
    metricId,
    title,
    projectId,
    projectTitle: `Проект ${projectId}`,
    groupId: '5',
    scores,
});

const ids = (items: { id: string }[]): string[] => items.map((i) => i.id);

describe('rankMetricCandidates', () => {
    it('«ЦИ»: слово «ЦИ» выше подстроки внутри слов, архивная после рабочих', () => {
        const noise = Array.from({ length: 41 }, (_, i) =>
            c(`n${String(i)}`, `Коммуникация ${String(i)}`, 1000 + i),
        );
        const res = rankMetricCandidates(
            'ЦИ',
            [
                ...noise,
                c('9965', 'Продажа ЦИ', 50),
                c('1', '[OLD] Продажа ЦИ', 900),
                c('2', 'Продажа ЦИ', 30, 'p2'),
            ],
            20,
        );
        expect(ids(res).slice(0, 3)).toEqual(['9965', '2', '1']);
        expect(res[0]).toMatchObject({ name: 'Продажа ЦИ', kind: 'metric' });
        expect(res[0]?.extra).toEqual({
            projectId: 'p1',
            projectTitle: 'Проект p1',
            groupId: '5',
            scores: 50,
        });
        expect(res[2]?.extra).toMatchObject({ archived: 'yes' });
    });

    it('точное совпадение названия выше частичного при меньшем числе оценок', () => {
        const res = rankMetricCandidates(
            'приветствие',
            [c('1', 'Приветствие и представление', 500), c('2', 'Приветствие', 10)],
            20,
        );
        expect(ids(res)).toEqual(['2', '1']);
    });

    it('совпадение по id и ё=е', () => {
        const res = rankMetricCandidates(
            '9965',
            [c('9965', 'Что угодно', 0), c('1', 'Ёлка', 5)],
            20,
        );
        expect(res[0]?.id).toBe('9965');
        expect(ids(rankMetricCandidates('елка', [c('1', 'Ёлка', 5)], 20))).toEqual(['1']);
    });

    it('scores = 0 ниже рабочих при равном tier, не отбрасываются', () => {
        const res = rankMetricCandidates(
            'ци',
            [c('1', 'Продажа ЦИ', 0), c('2', 'Оценка ЦИ', 3), c('3', '(old) ЦИ', 99)],
            20,
        );
        expect(ids(res)).toEqual(['2', '3', '1']);
    });

    it('fallback по числу совпавших токенов: меньше совпало - ниже', () => {
        const res = rankMetricCandidates(
            'озвучивание ци',
            [c('1', 'Озвучивание цены', 100), c('2', 'Продажа ЦИ', 1), c('3', 'Озвучивание ЦИ', 1)],
            20,
        );
        expect(res[0]?.id).toBe('3');
        expect(ids(res).sort()).toEqual(['1', '2', '3']);
    });

    it('при равенстве: scores desc, title, metricId; обрезка до limit', () => {
        const res = rankMetricCandidates(
            'ци',
            [c('3', 'Б ЦИ', 5), c('2', 'А ЦИ', 5), c('1', 'А ЦИ', 5), c('4', 'В ЦИ', 9)],
            3,
        );
        expect(ids(res)).toEqual(['4', '1', '2']);
    });

    it('fallback «озвучивание ЦИ»: целое слово «ЦИ» выше подстроки внутри слов', () => {
        const res = rankMetricCandidates(
            'озвучивание ЦИ',
            [
                c('1', 'Запрос рекомендации', 18434),
                c('2', 'Квалификация клиента', 18434),
                c('3', 'Презентация продукта', 18434),
                c('4', 'Продажа ЦИ', 47),
            ],
            10,
        );
        expect(ids(res)[0]).toBe('4');
    });

    it('пустой запрос даёт пустой список', () => {
        expect(rankMetricCandidates('  ', [c('1', 'А', 1)], 20)).toEqual([]);
    });
});
