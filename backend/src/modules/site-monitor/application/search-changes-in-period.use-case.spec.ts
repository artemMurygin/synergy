import { testSettings } from './test-doubles';
import { describe, expect, it } from 'vitest';
import { ArgumentInvalidError } from '../../../shared/errors';
import { SiteMonitorAccessPort } from '../domain/ports/site-monitor-access.port';
import type { SiteMonitorReportQueryPort } from './ports/site-monitor-report-query.port';
import type { PeriodCursor, PeriodSearchView } from './views/site-monitor-report.views';
import { SiteMonitorAccessDeniedError } from './errors';
import { SearchChangesInPeriodUseCase } from './search-changes-in-period.use-case';

class FakeAccess extends SiteMonitorAccessPort {
    allowed = true;
    async canRead(): Promise<boolean> {
        return Promise.resolve(this.allowed);
    }
}

const CURSOR: PeriodCursor = { date: '2026-11-26', tagRank: 1, position: 4, cardKey: 'abc' };

/** Реализует только нужный use case'у метод порта. */
class FakeQuery {
    inputs: unknown[] = [];
    next: PeriodCursor | null = null;

    searchChangesInPeriod(input: unknown): Promise<PeriodSearchView> {
        this.inputs.push(input);
        return Promise.resolve({
            items: [],
            next: this.next,
            aggregates: { byDate: [], byTag: [], bySection: [] },
        });
    }
}

function setup(): {
    access: FakeAccess;
    query: FakeQuery;
    useCase: SearchChangesInPeriodUseCase;
} {
    const access = new FakeAccess();
    const query = new FakeQuery();
    return {
        access,
        query,
        useCase: new SearchChangesInPeriodUseCase(
            access,
            query as unknown as SiteMonitorReportQueryPort,
            testSettings,
        ),
    };
}

describe('SearchChangesInPeriodUseCase', () => {
    it('rejects a user without the right and does not query', async () => {
        const { access, query, useCase } = setup();
        access.allowed = false;
        await expect(
            useCase.execute({ userId: 'u', from: '2026-11-01', to: '2026-11-02' }),
        ).rejects.toBeInstanceOf(SiteMonitorAccessDeniedError);
        expect(query.inputs).toEqual([]);
    });

    it('delegates with defaults and normalised filters', async () => {
        const { query, useCase } = setup();
        await useCase.execute({
            userId: 'u',
            from: '2026-11-01',
            to: '2026-11-26',
            tags: ['техническое'],
            substantive: true,
            section: '/about',
            q: 'цена',
        });
        expect(query.inputs).toEqual([
            {
                from: '2026-11-01',
                to: '2026-11-26',
                filter: {
                    tags: ['техническое'],
                    substantive: true,
                    section: '/about',
                    q: 'цена',
                },
                limit: 20,
                cursor: null,
            },
        ]);
    });

    it('accepts a period of exactly 92 days and rejects 93', async () => {
        const { useCase } = setup();
        await expect(
            useCase.execute({ userId: 'u', from: '2026-08-26', to: '2026-11-26' }),
        ).resolves.toBeDefined();
        await expect(
            useCase.execute({ userId: 'u', from: '2026-08-25', to: '2026-11-26' }),
        ).rejects.toBeInstanceOf(ArgumentInvalidError);
    });

    it('rejects from after to and malformed dates', async () => {
        const { useCase } = setup();
        await expect(
            useCase.execute({ userId: 'u', from: '2026-11-27', to: '2026-11-26' }),
        ).rejects.toBeInstanceOf(ArgumentInvalidError);
        await expect(
            useCase.execute({ userId: 'u', from: '26.11.2026', to: '2026-11-26' }),
        ).rejects.toBeInstanceOf(ArgumentInvalidError);
    });

    it('rejects an unknown tag, a short query and a bad limit', async () => {
        const { useCase } = setup();
        const range = { userId: 'u', from: '2026-11-01', to: '2026-11-02' };
        await expect(useCase.execute({ ...range, tags: ['нет'] })).rejects.toBeInstanceOf(
            ArgumentInvalidError,
        );
        await expect(useCase.execute({ ...range, q: 'a' })).rejects.toBeInstanceOf(
            ArgumentInvalidError,
        );
        await expect(useCase.execute({ ...range, limit: 101 })).rejects.toBeInstanceOf(
            ArgumentInvalidError,
        );
    });

    it('round-trips the cursor as an opaque string', async () => {
        const { query, useCase } = setup();
        query.next = CURSOR;
        const first = await useCase.execute({ userId: 'u', from: '2026-11-01', to: '2026-11-26' });
        expect(typeof first.nextCursor).toBe('string');

        query.next = null;
        const second = await useCase.execute({
            userId: 'u',
            from: '2026-11-01',
            to: '2026-11-26',
            cursor: first.nextCursor ?? undefined,
        });
        expect(second.nextCursor).toBeNull();
        expect((query.inputs[1] as { cursor: unknown }).cursor).toEqual(CURSOR);
    });

    it('rejects a garbage cursor', async () => {
        const { useCase } = setup();
        await expect(
            useCase.execute({
                userId: 'u',
                from: '2026-11-01',
                to: '2026-11-26',
                cursor: 'not-a-cursor',
            }),
        ).rejects.toBeInstanceOf(ArgumentInvalidError);
    });
});
