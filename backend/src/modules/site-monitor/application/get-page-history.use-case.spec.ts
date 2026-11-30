import { testSettings } from './test-doubles';
import { describe, expect, it } from 'vitest';
import { ArgumentInvalidError } from '../../../shared/errors';
import { SiteMonitorAccessPort } from '../domain/ports/site-monitor-access.port';
import type { SiteMonitorReportQueryPort } from './ports/site-monitor-report-query.port';
import type { PageHistoryItemView } from './views/site-monitor-report.views';
import { SiteMonitorAccessDeniedError } from './errors';
import { GetPageHistoryUseCase } from './get-page-history.use-case';

class FakeAccess extends SiteMonitorAccessPort {
    allowed = true;
    async canRead(): Promise<boolean> {
        return Promise.resolve(this.allowed);
    }
}

/** Реализует только нужный use case'у метод порта. */
class FakeQuery {
    inputs: unknown[] = [];
    items: PageHistoryItemView[] = [{ date: '2026-11-26', event: 'added' }];
    total = 7;

    pageHistory(input: unknown): Promise<{ items: PageHistoryItemView[]; total: number }> {
        this.inputs.push(input);
        return Promise.resolve({ items: this.items, total: this.total });
    }
}

function setup(): { access: FakeAccess; query: FakeQuery; useCase: GetPageHistoryUseCase } {
    const access = new FakeAccess();
    const query = new FakeQuery();
    return {
        access,
        query,
        useCase: new GetPageHistoryUseCase(
            access,
            query as unknown as SiteMonitorReportQueryPort,
            testSettings,
        ),
    };
}

const RANGE = { from: '2026-11-01', to: '2026-11-26' };

describe('GetPageHistoryUseCase', () => {
    it('rejects a user without the right and does not query', async () => {
        const { access, query, useCase } = setup();
        access.allowed = false;
        await expect(useCase.execute({ userId: 'u', path: '/a', ...RANGE })).rejects.toBeInstanceOf(
            SiteMonitorAccessDeniedError,
        );
        expect(query.inputs).toEqual([]);
    });

    it('normalises a full url to a path and applies the default limit', async () => {
        const { query, useCase } = setup();
        const result = await useCase.execute({
            userId: 'u',
            path: 'https://synergy.ru/about/team/?x=1',
            ...RANGE,
        });
        expect(query.inputs).toEqual([{ path: '/about/team', ...RANGE, limit: 20 }]);
        expect(result).toEqual({ items: [{ date: '2026-11-26', event: 'added' }], total: 7 });
    });

    it('rejects an invalid path, period or limit', async () => {
        const { useCase } = setup();
        await expect(
            useCase.execute({ userId: 'u', path: 'about', ...RANGE }),
        ).rejects.toBeInstanceOf(ArgumentInvalidError);
        await expect(
            useCase.execute({ userId: 'u', path: '/a', from: '2026-01-01', to: '2026-11-26' }),
        ).rejects.toBeInstanceOf(ArgumentInvalidError);
        await expect(
            useCase.execute({ userId: 'u', path: '/a', ...RANGE, limit: 0 }),
        ).rejects.toBeInstanceOf(ArgumentInvalidError);
    });
});
