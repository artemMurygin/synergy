import { describe, expect, it } from 'vitest';
import { ArgumentInvalidError } from '../../../../../shared/errors';
import { MetricGrade } from '../../value-objects/metric-grade.value-object';
import { Metric, type CreateMetricProps } from './metric.entity';

function buildProps(overrides: Partial<CreateMetricProps> = {}): CreateMetricProps {
    return {
        metricId: 'm1',
        projectId: 'p1',
        groupId: 'g1',
        title: 'Приветствие',
        description: null,
        examples: null,
        recommendationsPrompt: null,
        exceptions: null,
        color: null,
        minScore: 0,
        maxScore: 5,
        isSumScore: false,
        isRecommendationsActive: false,
        isActive: true,
        createdAt: null,
        grades: [
            new MetricGrade({ value: 0, description: 'Нет' }),
            new MetricGrade({ value: 5, description: 'Да' }),
        ],
        ...overrides,
    };
}

describe('Metric', () => {
    it('keeps grades and ids', () => {
        const metric = Metric.create(buildProps());

        expect(metric.metricId).toBe('m1');
        expect(metric.groupId).toBe('g1');
        expect(metric.grades.map((grade) => grade.value)).toEqual([0, 5]);
    });

    it('rejects duplicate grades by value', () => {
        expect(() =>
            Metric.create(
                buildProps({
                    grades: [
                        new MetricGrade({ value: 1, description: 'a' }),
                        new MetricGrade({ value: 1, description: 'b' }),
                    ],
                }),
            ),
        ).toThrow(ArgumentInvalidError);
    });

    it('rejects minScore greater than maxScore', () => {
        expect(() => Metric.create(buildProps({ minScore: 6, maxScore: 5 }))).toThrow(
            ArgumentInvalidError,
        );
    });

    it('rejects a blank title', () => {
        expect(() => Metric.create(buildProps({ title: ' ' }))).toThrow(ArgumentInvalidError);
    });

    it('allows a metric without a group', () => {
        expect(Metric.create(buildProps({ groupId: null })).groupId).toBeNull();
    });
});
