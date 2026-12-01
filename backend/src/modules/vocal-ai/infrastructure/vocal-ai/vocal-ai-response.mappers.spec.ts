import { describe, expect, it } from 'vitest';
import { callListItemFixture } from './fixtures/vocal-ai-api.fixtures';
import { toCallCardDto, toMetric } from './vocal-ai-response.mappers';
import { callCardSchema, metricsSchema } from './vocal-ai-response.schemas';

describe('toMetric', () => {
    it('склеивает описания градаций с одинаковым баллом, а не отклоняет метрику', () => {
        const [response] = metricsSchema.parse([
            {
                id: 10,
                title: 'Запрос рекомендации',
                minScore: -3,
                maxScore: 0,
                scores: [
                    { value: 0, description: 'Рекомендация запрошена' },
                    { value: 0, description: 'Клиент был в негативе' },
                    { value: -3, description: 'Рекомендация не запрошена' },
                ],
            },
        ]);

        const metric = toMetric(response, '1');

        expect(metric.grades.map((grade) => [grade.value, grade.description])).toEqual([
            [0, 'Рекомендация запрошена\n\nКлиент был в негативе'],
            [-3, 'Рекомендация не запрошена'],
        ]);
    });
});

describe('toCallCardDto: длительность', () => {
    const durationOf = (duration: unknown): number | null => {
        const card = callCardSchema.parse(
            callListItemFixture({ fileInfo: { id: 9001, duration_seconds: duration } }),
        );
        return toCallCardDto(card, '515').file.durationSeconds;
    };

    it.each([
        [367.85, 368],
        [871.49, 871],
        [300, 300],
        [0, 0],
        [null, null],
    ])('%s сек -> %s', (duration, expected) => {
        expect(durationOf(duration)).toBe(expected);
    });
});
