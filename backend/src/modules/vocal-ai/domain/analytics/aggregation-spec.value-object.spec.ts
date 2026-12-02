import { describe, expect, it } from 'vitest';
import { ArgumentInvalidError } from '../../../../shared/errors';
import { AggregationSpec } from './aggregation-spec.value-object';

const bad = (props: Parameters<typeof AggregationSpec.create>[0], message?: string): void => {
    expect(() => AggregationSpec.create(props)).toThrow(
        message !== undefined && message !== '' ? new RegExp(message) : ArgumentInvalidError,
    );
};

describe('AggregationSpec', () => {
    it('applies defaults: calls measure, limit 50, minCalls 0', () => {
        const s = AggregationSpec.create({});
        expect(s.groupBy).toEqual([]);
        expect(s.measures).toEqual(['calls']);
        expect(s.limit).toBe(50);
        expect(s.minCalls).toBe(0);
        expect(s.having).toEqual([]);
    });

    it('allows up to two distinct dimensions', () => {
        expect(AggregationSpec.create({ groupBy: ['employee', 'month'] }).groupBy).toEqual([
            'employee',
            'month',
        ]);
        bad({ groupBy: ['employee', 'month', 'project'] });
        bad({ groupBy: ['employee', 'employee'] });
    });

    it('limit: max 500, positive integer', () => {
        expect(AggregationSpec.create({ limit: 500 }).limit).toBe(500);
        bad({ limit: 501 });
        bad({ limit: 0 });
        bad({ limit: 1.5 });
    });

    it('minCalls must be >= 0', () => {
        expect(AggregationSpec.create({ minCalls: 0 }).minCalls).toBe(0);
        bad({ minCalls: -1 });
    });

    it('metric measures need groupBy metric or metricId', () => {
        bad({ measures: ['metric_avg_pct'] }, 'Неподходящий показатель');
        expect(
            AggregationSpec.create({ measures: ['metric_avg_pct'], groupBy: ['metric'] }).measures,
        ).toEqual(['metric_avg_pct']);
        expect(
            AggregationSpec.create({ measures: ['metric_fail_share'], metricId: 'm1' }).metricIds,
        ).toEqual(['m1']);
    });

    it('metricIds: набор метрик, без дублей, metricId превращается в набор из одного', () => {
        const s = AggregationSpec.create({
            measures: ['metric_avg_pct'],
            metricIds: ['1', '2', '1'],
        });
        expect(s.metricIds).toEqual(['1', '2']);
        expect('metricId' in s).toBe(false);
        expect(AggregationSpec.create({}).metricIds).toEqual([]);
    });

    it('metricIds: конфликт с metricId, пустой набор и больше 50', () => {
        bad({ metricId: '1', metricIds: ['2'] }, 'передайте metricId или metricIds, не оба');
        bad({ metricIds: [] });
        bad({ metricIds: Array.from({ length: 51 }, (_, i) => String(i + 1)) });
        expect(
            AggregationSpec.create({
                metricIds: Array.from({ length: 50 }, (_, i) => String(i + 1)),
            }).metricIds,
        ).toHaveLength(50);
    });

    it('metricIds снимает требование groupBy metric для показателей метрики', () => {
        expect(
            AggregationSpec.create({ measures: ['metric_avg_pct'], metricIds: ['1', '2'] })
                .measures,
        ).toEqual(['metric_avg_pct']);
    });

    it('groupBy tag and tag measures need tagId', () => {
        bad({ groupBy: ['tag'] }, 'Неподходящий показатель');
        bad({ measures: ['tag_share'] }, 'Неподходящий показатель');
        const s = AggregationSpec.create({
            groupBy: ['tag'],
            measures: ['tag_share'],
            tagId: 't1',
        });
        expect(s.tagId).toBe('t1');
    });

    it('having and sort only by requested measures', () => {
        bad(
            { measures: ['calls'], having: [{ measure: 'avg_score_pct', min: 50 }] },
            'Неподходящий показатель',
        );
        bad(
            { measures: ['calls'], sort: { by: 'avg_score_pct', dir: 'desc' } },
            'Неподходящий показатель',
        );
        const s = AggregationSpec.create({
            measures: ['calls', 'avg_score_pct'],
            having: [{ measure: 'avg_score_pct', max: 60 }],
            sort: { by: 'avg_score_pct', dir: 'asc' },
        });
        expect(s.sort).toEqual({ by: 'avg_score_pct', dir: 'asc' });
        expect(s.having[0].max).toBe(60);
    });

    it('rejects having with min > max and duplicate measures', () => {
        bad({ measures: ['calls'], having: [{ measure: 'calls', min: 5, max: 1 }] });
        bad({ measures: ['calls', 'calls'] });
    });

    it('default sort: first measure descending', () => {
        expect(AggregationSpec.create({ measures: ['avg_score_pct'] }).sort).toEqual({
            by: 'avg_score_pct',
            dir: 'desc',
        });
    });
});
