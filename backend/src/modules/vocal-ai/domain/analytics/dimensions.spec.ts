import { describe, expect, it } from 'vitest';
import {
    DIMENSIONS,
    isDimension,
    isMeasure,
    isMetricMeasure,
    isTagMeasure,
    MEASURES,
} from './dimensions';

describe('dimensions', () => {
    it('contains the closed list of dimensions', () => {
        expect([...DIMENSIONS].sort()).toEqual(
            [
                'employee',
                'department',
                'project',
                'day',
                'week',
                'month',
                'call_type',
                'field1',
                'field2',
                'field3',
                'field4',
                'field5',
                'field6',
                'fieldAi',
                'metric',
                'metric_group',
                'tag',
            ].sort(),
        );
        expect(isDimension('employee')).toBe(true);
        expect(isDimension('drop table')).toBe(false);
    });

    it('contains the closed list of measures', () => {
        for (const m of [
            'calls',
            'avg_score_pct',
            'min_score_pct',
            'max_score_pct',
            'problem_share',
            'avg_duration',
            'sum_duration',
            'metric_avg_score',
            'metric_avg_pct',
            'metric_fail_share',
            'exceptions',
            'exceptions_share',
            'tag_share',
        ]) {
            expect(MEASURES).toContain(m);
            expect(isMeasure(m)).toBe(true);
        }
        expect(isMeasure('x')).toBe(false);
    });

    it('flags metric and tag measures', () => {
        expect(isMetricMeasure('metric_avg_pct')).toBe(true);
        expect(isMetricMeasure('exceptions')).toBe(true);
        expect(isMetricMeasure('calls')).toBe(false);
        expect(isTagMeasure('tag_share')).toBe(true);
        expect(isTagMeasure('calls')).toBe(false);
    });
});
