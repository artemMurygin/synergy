import { describe, expect, it } from 'vitest';
import type { CallSearchItem, EmployeeCandidate } from '../../domain/analytics/analytics-results';
import { SearchSpec } from '../../domain/analytics/search-spec.value-object';
import { FakeCallAnalyticsQuery } from './analytics-test-doubles';
import { SearchCallsUseCase } from './search-calls.use-case';

const emp = (fullName: string, managerId: string): EmployeeCandidate => ({
    key: managerId,
    fullName,
    managerId,
    projects: [],
    calls: 1,
});

const CALL: CallSearchItem = {
    id: '1',
    callCreatedAt: null,
    employee: 'Иванов Иван Иванович',
    projectId: 'p1',
    spaceId: null,
    projectTitle: 'Проект',
    scorePercent: 80,
    durationSeconds: 60,
    problem: false,
};

function setup(): { query: FakeCallAnalyticsQuery; useCase: SearchCallsUseCase } {
    const query = new FakeCallAnalyticsQuery({
        employees: [
            emp('Иванов Иван Иванович', 'ivanov@example.test'),
            emp('Козлов Олег Игоревич', 'k1@example.test'),
            emp('Козлов Олег Петрович', 'k2@example.test'),
        ],
    });
    query.search.mockResolvedValue({ calls: [CALL], total: 7 });
    const org = { snapshot: () => Promise.reject(new Error('org не нужен')) };
    return { query, useCase: new SearchCallsUseCase(query, org) };
}

describe('SearchCallsUseCase', () => {
    it('возвращает calls, total и echo', async () => {
        const { query, useCase } = setup();
        const res = await useCase.execute(
            { employees: ['Иванов Иван Иванович'] },
            SearchSpec.create({}),
        );
        expect(res.kind).toBe('ok');
        if (res.kind !== 'ok') return;
        expect(res.calls).toEqual([CALL]);
        expect(res.total).toBe(7);
        expect(res.echo.toJSON().employees).toEqual(['Иванов Иван Иванович']);
        expect(query.search).toHaveBeenCalledTimes(1);
    });

    it('ранний ответ ambiguous без запроса', async () => {
        const { query, useCase } = setup();
        const res = await useCase.execute({ employees: ['Козлов Олег'] }, SearchSpec.create({}));
        expect(res.kind).toBe('ambiguous');
        expect(query.search).not.toHaveBeenCalled();
    });

    it('ранний ответ not_found без запроса', async () => {
        const { query, useCase } = setup();
        const res = await useCase.execute({ employees: ['Никто'] }, SearchSpec.create({}));
        expect(res.kind).toBe('not_found');
        expect(query.search).not.toHaveBeenCalled();
    });
});
