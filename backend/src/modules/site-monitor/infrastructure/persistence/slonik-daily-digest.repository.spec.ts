import { randomUUID } from 'node:crypto';
import { PinoLogger } from 'nestjs-pino';
import { Client } from 'pg';
import { createPool, type DatabasePool } from 'slonik';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { migrate } from '../../../../database/postgres/migrator';
import { TransactionRunner } from '../../../../database/postgres/transaction-runner';
import { ReportDate } from '../../domain/report-date';
import { SlonikDailyDigestRepository } from './slonik-daily-digest.repository';

// Интеграционный тест: нужна PostgreSQL. Без PROGRAMS_ETL_TEST_ADMIN_URL тест пропускается.
const adminUrl = process.env.PROGRAMS_ETL_TEST_ADMIN_URL;

function withDatabase(url: string, database: string): string {
    const parsed = new URL(url);
    parsed.pathname = `/${database}`;
    return parsed.toString();
}

const T0 = new Date('2026-11-26T08:00:00.000Z');
const minutes = (n: number): Date => new Date(T0.getTime() + n * 60_000);
const DATE = ReportDate.parse('2026-11-26');

describe.skipIf(adminUrl === undefined)('SlonikDailyDigestRepository', () => {
    const dbName = `sm_digest_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
    let client: Client;
    let pool: DatabasePool;
    let repo: SlonikDailyDigestRepository;

    beforeAll(async () => {
        const admin = new Client({ connectionString: adminUrl });
        await admin.connect();
        await admin.query(`CREATE DATABASE ${dbName}`);
        await admin.end();
        const dbUrl = withDatabase(adminUrl ?? '', dbName);
        await migrate(dbUrl);
        client = new Client({ connectionString: dbUrl });
        await client.connect();
        pool = await createPool(dbUrl);
        repo = new SlonikDailyDigestRepository(
            new TransactionRunner(pool, new PinoLogger({ pinoHttp: { level: 'silent' } })),
        );
    }, 60_000);

    afterAll(async () => {
        await pool.end();
        await client.end();
        const admin = new Client({ connectionString: adminUrl });
        await admin.connect();
        await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
        await admin.end();
    });

    beforeEach(async () => {
        await client.query('DELETE FROM site_monitor_digests');
    });

    const first = async <T extends object>(text: string): Promise<T> =>
        (await client.query<T>(text)).rows[0];
    const count = async (): Promise<number> =>
        Number((await first<{ c: string }>('SELECT count(*) AS c FROM site_monitor_digests')).c);

    it('createIfAbsent keeps one digest per date', async () => {
        const firstRun = randomUUID();
        await repo.createIfAbsent(DATE, firstRun);
        await repo.createIfAbsent(DATE, randomUUID());
        expect(await count()).toBe(1);
        const row = await first<{ run_id: string; status: string }>(
            'SELECT run_id, status FROM site_monitor_digests',
        );
        expect(row.run_id).toBe(firstRun);
        expect(row.status).toBe('pending');
    });

    it('reserve takes a pending digest', async () => {
        const runId = randomUUID();
        await repo.createIfAbsent(DATE, runId);
        const digest = await repo.reserve(DATE, T0, minutes(-2));
        expect(digest?.status).toBe('sending');
        expect(digest?.runId).toBe(runId);
        expect(digest?.date.value).toBe('2026-11-26');
        expect(digest?.reservedAt?.getTime()).toBe(T0.getTime());
    });

    it('reserve returns null for a missing digest', async () => {
        expect(await repo.reserve(DATE, T0, minutes(-2))).toBeNull();
    });

    it('reserve returns null for a fresh sending reservation', async () => {
        await repo.createIfAbsent(DATE, randomUUID());
        await repo.reserve(DATE, T0, minutes(-2));
        expect(await repo.reserve(DATE, minutes(1), minutes(-1))).toBeNull();
    });

    it('reserve takes over a stale sending reservation', async () => {
        await repo.createIfAbsent(DATE, randomUUID());
        await repo.reserve(DATE, T0, minutes(-2));
        const digest = await repo.reserve(DATE, minutes(5), minutes(3));
        expect(digest?.status).toBe('sending');
        expect(digest?.reservedAt?.getTime()).toBe(minutes(5).getTime());
    });

    it('two parallel reserves give the digest to only one', async () => {
        await repo.createIfAbsent(DATE, randomUUID());
        const results = await Promise.all([
            repo.reserve(DATE, T0, minutes(-2)),
            repo.reserve(DATE, T0, minutes(-2)),
        ]);
        expect(results.filter((r) => r !== null)).toHaveLength(1);
    });

    it('save persists sent state with a bigint message id', async () => {
        await repo.createIfAbsent(DATE, randomUUID());
        const digest = await repo.reserve(DATE, T0, minutes(-2));
        digest?.markSent(minutes(1), 9_007_199_254_740_993n);
        if (digest) await repo.save(digest);
        const row = await first<{ status: string; mid: string; sent_at: Date }>(
            'SELECT status, telegram_message_id::text AS mid, sent_at FROM site_monitor_digests',
        );
        expect(row.status).toBe('sent');
        expect(row.mid).toBe('9007199254740993');
        expect(new Date(row.sent_at).getTime()).toBe(minutes(1).getTime());
        expect(await repo.reserve(DATE, minutes(10), minutes(8))).toBeNull();
    });

    it('save persists release for retry and failure reasons', async () => {
        await repo.createIfAbsent(DATE, randomUUID());
        const digest = await repo.reserve(DATE, T0, minutes(-2));
        digest?.releaseForRetry();
        if (digest) await repo.save(digest);
        const released = await first<{ status: string; reserved_at: Date | null }>(
            'SELECT status, reserved_at FROM site_monitor_digests',
        );
        expect(released.status).toBe('pending');
        expect(released.reserved_at).toBeNull();

        const again = await repo.reserve(DATE, minutes(1), minutes(-1));
        again?.fail('chat_unavailable');
        if (again) await repo.save(again);
        const failed = await first<{ status: string; failure_reason: string }>(
            'SELECT status, failure_reason FROM site_monitor_digests',
        );
        expect(failed.status).toBe('failed');
        expect(failed.failure_reason).toBe('chat_unavailable');
    });
});
