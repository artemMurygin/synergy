import type { PinoLogger } from 'nestjs-pino';
import { describe, expect, it, vi } from 'vitest';
import { BlockKey } from '../domain/block-key';
import { CardKey } from '../domain/card-key';
import { MonitorRun, type RunStatus } from '../domain/monitor-run';
import type {
    StaleRuns,
    StaleRunsCriteria,
} from '../domain/ports/site-monitor-run-repository.port';
import { ReportDate } from '../domain/report-date';
import { PurgeSiteMonitorDataUseCase } from './purge-site-monitor-data.use-case';
import { InMemoryRunRepository, InMemoryShotStorage, testSettings } from './test-doubles';

const NOW = new Date('2026-11-27T03:30:00Z');
const CARD = CardKey.parse('a'.repeat(64));
const BLOCK = BlockKey.parse('changed:0');
const HOUR = 3_600_000;

/** Репозиторий с настоящим отбором устаревших прогонов по критериям. */
class StaleAwareRepository extends InMemoryRunRepository {
    criteria: StaleRunsCriteria | null = null;
    failSaveFor: string | null = null;

    override async findStale(criteria: StaleRunsCriteria): Promise<StaleRuns> {
        this.criteria = criteria;
        const runs = [...this.runs.values()];
        const ids = (filter: (run: MonitorRun) => boolean): string[] =>
            runs.filter(filter).map((run) => run.id);
        return Promise.resolve({
            drafts: ids(
                (run) =>
                    run.status === 'uploading' &&
                    run.createdAt.getTime() < criteria.uploadingBefore.getTime(),
            ),
            superseded: ids((run) => run.status === 'superseded'),
            expiredShots: ids(
                (run) =>
                    run.status === 'published' &&
                    run.shotsPurgedAt === null &&
                    run.date.isBefore(criteria.publishedShotsBefore),
            ),
        });
    }

    override async save(run: MonitorRun): Promise<void> {
        if (run.id === this.failSaveFor) return Promise.reject(new Error('save failed'));
        return super.save(run);
    }
}

function makeRun(
    id: string,
    status: RunStatus,
    date: string,
    createdAt: Date = new Date(NOW.getTime() - 100 * 24 * HOUR),
): MonitorRun {
    const run = MonitorRun.createUploading({
        id,
        date: ReportDate.parse(date),
        oldDate: null,
        header: {
            pagesChecked: 1,
            added: 0,
            removed: 0,
            changedPages: 0,
            cards: 1,
            sharedFiltered: { appeared: 0, disappeared: 0, pagesTotal: 0 },
            ignoredByRules: 0,
        },
        reliabilitySummary: { notDownloaded: 0, doubtful: 0 },
        now: createdAt,
        shots: [{ cardKey: CARD, blockKey: BLOCK, side: 'new', unavailable: null }],
    });
    run.acceptShot(CARD, BLOCK, 'new', `site-monitor/${id}/shot.png`, 5);
    if (status !== 'uploading') run.publish(createdAt);
    if (status === 'superseded') run.supersede();
    return run;
}

function setup(): {
    runs: StaleAwareRepository;
    storage: InMemoryShotStorage;
    warn: ReturnType<typeof vi.fn>;
    purge: PurgeSiteMonitorDataUseCase;
} {
    const runs = new StaleAwareRepository();
    const storage = new InMemoryShotStorage();
    const warn = vi.fn();
    const logger = { warn, info: vi.fn(), error: vi.fn(), setContext: () => undefined };
    const purge = new PurgeSiteMonitorDataUseCase(
        runs,
        storage,
        testSettings,
        logger as unknown as PinoLogger,
    );
    return { runs, storage, warn, purge };
}

describe('PurgeSiteMonitorDataUseCase', () => {
    it('deletes drafts older than 24h: S3 prefix first, then the row', async () => {
        const { runs, storage, purge } = setup();
        runs.runs.set(
            'old-draft',
            makeRun('old-draft', 'uploading', '2026-11-26', new Date(NOW.getTime() - 25 * HOUR)),
        );
        runs.runs.set(
            'fresh-draft',
            makeRun('fresh-draft', 'uploading', '2026-11-27', new Date(NOW.getTime() - 23 * HOUR)),
        );
        const order: string[] = [];
        vi.spyOn(storage, 'deleteRunPrefix').mockImplementation((id) => {
            order.push(`s3:${id}`);
            return Promise.resolve();
        });
        vi.spyOn(runs, 'deleteRun').mockImplementation((id) => {
            order.push(`row:${id}`);
            runs.runs.delete(id);
            return Promise.resolve();
        });

        const result = await purge.execute({ now: NOW });

        expect(order).toEqual(['s3:old-draft', 'row:old-draft']);
        expect(result).toEqual({ draftsDeleted: 1, supersededDeleted: 0, runsShotsPurged: 0 });
        expect([...runs.runs.keys()]).toEqual(['fresh-draft']);
    });

    it('deletes superseded runs (S3 prefix, then row)', async () => {
        const { runs, storage, purge } = setup();
        runs.runs.set(
            's1',
            makeRun('s1', 'superseded', '2026-11-26', new Date(NOW.getTime() - HOUR)),
        );

        const result = await purge.execute({ now: NOW });

        expect(storage.deletedPrefixes).toEqual(['s1']);
        expect(runs.runs.has('s1')).toBe(false);
        expect(result.supersededDeleted).toBe(1);
    });

    it('purges shots of published runs older than 90 days and keeps the run', async () => {
        const { runs, storage, purge } = setup();
        runs.runs.set('old', makeRun('old', 'published', '2026-08-01'));

        const result = await purge.execute({ now: NOW });

        expect(storage.deletedPrefixes).toEqual(['old']);
        const run = runs.runs.get('old');
        expect(run?.shotsPurgedAt).toEqual(NOW);
        expect(run?.shots[0].unavailable).toBe('expired');
        expect(run?.shots[0].objectKey).toBeNull();
        expect(result.runsShotsPurged).toBe(1);
        expect(runs.criteria?.publishedShotsBefore.value).toBe('2026-08-29');
    });

    it('leaves a published report of the same day and a recent one untouched', async () => {
        const { runs, storage, purge } = setup();
        runs.runs.set(
            'today',
            makeRun('today', 'published', '2026-11-27', new Date(NOW.getTime() - HOUR)),
        );
        runs.runs.set('recent', makeRun('recent', 'published', '2026-09-01'));

        const result = await purge.execute({ now: NOW });

        expect(storage.deletedPrefixes).toEqual([]);
        expect(runs.runs.get('today')?.shotsPurgedAt).toBeNull();
        expect(runs.runs.get('recent')?.shots[0].objectKey).not.toBeNull();
        expect(result).toEqual({ draftsDeleted: 0, supersededDeleted: 0, runsShotsPurged: 0 });
    });

    it('does not delete the row when the S3 cleanup fails, and goes on with the other runs', async () => {
        const { runs, storage, warn, purge } = setup();
        runs.runs.set(
            'bad',
            makeRun('bad', 'superseded', '2026-11-20', new Date(NOW.getTime() - 2 * HOUR)),
        );
        runs.runs.set(
            'good',
            makeRun('good', 'superseded', '2026-11-21', new Date(NOW.getTime() - HOUR)),
        );
        runs.runs.set('shots', makeRun('shots', 'published', '2026-07-01'));
        const original = storage.deleteRunPrefix.bind(storage);
        vi.spyOn(storage, 'deleteRunPrefix').mockImplementation((id) =>
            id === 'bad' ? Promise.reject(new Error('storage down')) : original(id),
        );
        runs.failSaveFor = 'shots';

        const result = await purge.execute({ now: NOW });

        expect(runs.runs.has('bad')).toBe(true);
        expect(runs.runs.has('good')).toBe(false);
        expect(result).toEqual({ draftsDeleted: 0, supersededDeleted: 1, runsShotsPurged: 0 });
        expect(warn).toHaveBeenCalledTimes(2);
    });
});
