import { testSettings } from './test-doubles';
import { describe, expect, it } from 'vitest';
import { ArgumentInvalidError } from '../../../shared/errors';
import { RunNotFoundError } from '../domain/errors';
import { SiteMonitorAccessPort } from '../domain/ports/site-monitor-access.port';
import { SiteMonitorReportQueryPort } from './ports/site-monitor-report-query.port';
import type { PublishedRunView } from './views/site-monitor-report.views';
import { SiteMonitorAccessDeniedError } from './errors';
import { GetReliabilityUseCase } from './get-reliability.use-case';
import { GetRunOverviewUseCase } from './get-run-overview.use-case';
import { ListAddedPagesUseCase } from './list-added-pages.use-case';
import { ListChangeCardsUseCase } from './list-change-cards.use-case';
import { ListRemovedPagesUseCase } from './list-removed-pages.use-case';
import { ListRunsUseCase } from './list-runs.use-case';

class FakeAccess extends SiteMonitorAccessPort {
    allowed = true;
    async canRead(): Promise<boolean> {
        return Promise.resolve(this.allowed);
    }
}

const RUN: PublishedRunView = {
    runId: 'run-1',
    date: '2026-11-26',
    oldDate: '2026-11-24',
    pagesChecked: 10,
    publishedAt: new Date('2026-11-26T10:00:00Z'),
};

class FakeQuery extends SiteMonitorReportQueryPort {
    searchChangesInPeriod(): never {
        throw new Error('not used');
    }
    pageHistory(): never {
        throw new Error('not used');
    }
    calls: { method: string; args: unknown[] }[] = [];
    published: PublishedRunView | null = RUN;

    private record(method: string, args: unknown[], result: unknown): Promise<never> {
        this.calls.push({ method, args });
        return Promise.resolve(result as never);
    }

    listRuns(input: { limit: number; before: string | null }): Promise<never> {
        return this.record('listRuns', [input], { items: [], nextBefore: null });
    }
    findPublishedRun(date: string): Promise<never> {
        return this.record('findPublishedRun', [date], this.published);
    }
    overview(runId: string): Promise<never> {
        return this.record('overview', [runId], { ...RUN });
    }
    listCards(runId: string, filter: unknown, page: unknown): Promise<never> {
        return this.record('listCards', [runId, filter, page], {
            items: [],
            total: 3,
            totalAll: 7,
        });
    }
    getCard(): Promise<never> {
        return this.record('getCard', [], null);
    }
    listAddedPages(runId: string, filter: unknown): Promise<never> {
        return this.record('listAddedPages', [runId, filter], { items: [], sections: [] });
    }
    listRemovedPages(runId: string, filter: unknown): Promise<never> {
        return this.record('listRemovedPages', [runId, filter], {
            items: [],
            sections: [],
            reasons: [],
        });
    }
    findPublishedShot(): Promise<never> {
        return this.record('findPublishedShot', [], null);
    }
    reliability(runId: string): Promise<never> {
        return this.record('reliability', [runId], { ignoredByRules: 1 });
    }
    last(): { method: string; args: unknown[] } {
        return this.calls[this.calls.length - 1];
    }
}

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type
function setup() {
    const access = new FakeAccess();
    const query = new FakeQuery();
    return { access, query };
}

describe('access', () => {
    it('every use case rejects a user without the right and does not touch the query', async () => {
        const { access, query } = setup();
        access.allowed = false;
        const calls = [
            new ListRunsUseCase(access, query, testSettings).execute({ userId: 'u' }),
            new GetRunOverviewUseCase(access, query).execute({ userId: 'u', date: 'latest' }),
            new ListChangeCardsUseCase(access, query, testSettings).execute({
                userId: 'u',
                date: 'latest',
            }),
            new ListAddedPagesUseCase(access, query).execute({ userId: 'u', date: 'latest' }),
            new ListRemovedPagesUseCase(access, query).execute({ userId: 'u', date: 'latest' }),
            new GetReliabilityUseCase(access, query).execute({ userId: 'u', date: 'latest' }),
        ];
        for (const call of calls) {
            await expect(call).rejects.toBeInstanceOf(SiteMonitorAccessDeniedError);
        }
        expect(query.calls).toEqual([]);
    });
});

describe('ListRunsUseCase', () => {
    it('defaults limit to 30 and delegates', async () => {
        const { access, query } = setup();
        await new ListRunsUseCase(access, query, testSettings).execute({ userId: 'u' });
        expect(query.last()).toEqual({ method: 'listRuns', args: [{ limit: 30, before: null }] });
    });

    it('passes a valid before and limit', async () => {
        const { access, query } = setup();
        await new ListRunsUseCase(access, query, testSettings).execute({
            userId: 'u',
            limit: 100,
            before: '2026-11-20',
        });
        expect(query.last().args).toEqual([{ limit: 100, before: '2026-11-20' }]);
    });

    it.each([0, 101, 1.5])('rejects limit %s', async (limit) => {
        const { access, query } = setup();
        await expect(
            new ListRunsUseCase(access, query, testSettings).execute({ userId: 'u', limit }),
        ).rejects.toBeInstanceOf(ArgumentInvalidError);
    });

    it('rejects a malformed before', async () => {
        const { access, query } = setup();
        await expect(
            new ListRunsUseCase(access, query, testSettings).execute({
                userId: 'u',
                before: '26.11.2026',
            }),
        ).rejects.toBeInstanceOf(ArgumentInvalidError);
    });
});

describe('GetRunOverviewUseCase', () => {
    it('resolves latest and returns the overview', async () => {
        const { access, query } = setup();
        const result = await new GetRunOverviewUseCase(access, query).execute({
            userId: 'u',
            date: 'latest',
        });
        expect(query.calls.map((c) => c.method)).toEqual(['findPublishedRun', 'overview']);
        expect(query.calls[0].args).toEqual(['latest']);
        expect(query.calls[1].args).toEqual(['run-1']);
        expect(result.date).toBe('2026-11-26');
    });

    it('throws RunNotFoundError when no published day', async () => {
        const { access, query } = setup();
        query.published = null;
        await expect(
            new GetRunOverviewUseCase(access, query).execute({ userId: 'u', date: '2026-01-01' }),
        ).rejects.toBeInstanceOf(RunNotFoundError);
    });

    it('rejects a malformed date', async () => {
        const { access, query } = setup();
        await expect(
            new GetRunOverviewUseCase(access, query).execute({ userId: 'u', date: 'yesterday' }),
        ).rejects.toBeInstanceOf(ArgumentInvalidError);
    });
});

describe('ListChangeCardsUseCase', () => {
    it('applies defaults and returns page info', async () => {
        const { access, query } = setup();
        const result = await new ListChangeCardsUseCase(access, query, testSettings).execute({
            userId: 'u',
            date: '2026-11-26',
        });
        expect(query.last()).toEqual({
            method: 'listCards',
            args: ['run-1', {}, { page: 1, pageSize: 20 }],
        });
        expect(result).toEqual({ items: [], total: 3, totalAll: 7, page: 1, pageSize: 20 });
    });

    it('passes filters', async () => {
        const { access, query } = setup();
        await new ListChangeCardsUseCase(access, query, testSettings).execute({
            userId: 'u',
            date: '2026-11-26',
            tags: ['новый контент'],
            substantive: true,
            section: '/about',
            q: 'цена',
            page: 2,
            pageSize: 50,
        });
        expect(query.last().args).toEqual([
            'run-1',
            { tags: ['новый контент'], substantive: true, section: '/about', q: 'цена' },
            { page: 2, pageSize: 50 },
        ]);
    });

    it('rejects unknown tag, short or long q, bad page and pageSize', async () => {
        const { access, query } = setup();
        const useCase = new ListChangeCardsUseCase(access, query, testSettings);
        const base = { userId: 'u', date: '2026-11-26' };
        for (const bad of [
            { tags: ['нет'] },
            { q: 'a' },
            { q: 'x'.repeat(201) },
            { page: 0 },
            { pageSize: 0 },
            { pageSize: 101 },
        ]) {
            await expect(useCase.execute({ ...base, ...bad })).rejects.toBeInstanceOf(
                ArgumentInvalidError,
            );
        }
    });

    it('accepts q of 2 and 200 characters', async () => {
        const { access, query } = setup();
        const useCase = new ListChangeCardsUseCase(access, query, testSettings);
        await useCase.execute({ userId: 'u', date: 'latest', q: 'ab' });
        await useCase.execute({ userId: 'u', date: 'latest', q: 'x'.repeat(200) });
    });

    it('throws RunNotFoundError for a missing day', async () => {
        const { access, query } = setup();
        query.published = null;
        await expect(
            new ListChangeCardsUseCase(access, query, testSettings).execute({
                userId: 'u',
                date: 'latest',
            }),
        ).rejects.toBeInstanceOf(RunNotFoundError);
    });
});

describe('ListAddedPagesUseCase / ListRemovedPagesUseCase', () => {
    it('delegate with filters', async () => {
        const { access, query } = setup();
        await new ListAddedPagesUseCase(access, query).execute({
            userId: 'u',
            date: 'latest',
            section: '/a',
            q: 'ab',
        });
        expect(query.last()).toEqual({
            method: 'listAddedPages',
            args: ['run-1', { section: '/a', q: 'ab' }],
        });
        await new ListRemovedPagesUseCase(access, query).execute({
            userId: 'u',
            date: 'latest',
            reason: 'http_404',
        });
        expect(query.last()).toEqual({
            method: 'listRemovedPages',
            args: ['run-1', { reason: 'http_404' }],
        });
    });

    it('reject too short q and unknown reason', async () => {
        const { access, query } = setup();
        await expect(
            new ListAddedPagesUseCase(access, query).execute({
                userId: 'u',
                date: 'latest',
                q: 'a',
            }),
        ).rejects.toBeInstanceOf(ArgumentInvalidError);
        await expect(
            new ListRemovedPagesUseCase(access, query).execute({
                userId: 'u',
                date: 'latest',
                reason: 'bogus',
            }),
        ).rejects.toBeInstanceOf(ArgumentInvalidError);
    });

    it('throw RunNotFoundError for a missing day', async () => {
        const { access, query } = setup();
        query.published = null;
        await expect(
            new ListAddedPagesUseCase(access, query).execute({ userId: 'u', date: 'latest' }),
        ).rejects.toBeInstanceOf(RunNotFoundError);
    });
});

describe('GetReliabilityUseCase', () => {
    it('delegates by run id', async () => {
        const { access, query } = setup();
        const result = await new GetReliabilityUseCase(access, query).execute({
            userId: 'u',
            date: '2026-11-26',
        });
        expect(query.last()).toEqual({ method: 'reliability', args: ['run-1'] });
        expect(result.ignoredByRules).toBe(1);
    });
});
