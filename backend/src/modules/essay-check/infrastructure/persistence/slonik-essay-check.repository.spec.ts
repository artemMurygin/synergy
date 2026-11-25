import { randomUUID } from 'node:crypto';
import { PinoLogger } from 'nestjs-pino';
import { Client } from 'pg';
import { createPool, type DatabasePool } from 'slonik';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { migrate } from '../../../../database/postgres/migrator';
import { TransactionRunner } from '../../../../database/postgres/transaction-runner';
import { EssayCheck } from '../../domain/essay-check';
import type { EssayCheckResult, EvaluationItem } from '../../domain/essay-check-result';
import { EssayText } from '../../domain/essay-text';
import { EssayTopic } from '../../domain/essay-topic';
import { SlonikEssayCheckRepository } from './slonik-essay-check.repository';

// Интеграционный тест: нужна PostgreSQL. Без PROGRAMS_ETL_TEST_ADMIN_URL тест пропускается.
const adminUrl = process.env.PROGRAMS_ETL_TEST_ADMIN_URL;

function withDatabase(url: string, database: string): string {
    const parsed = new URL(url);
    parsed.pathname = `/${database}`;
    return parsed.toString();
}

const T0 = new Date('2026-01-01T00:00:00.000Z');
const minutes = (n: number): Date => new Date(T0.getTime() + n * 60_000);

const item = (name: string, description: string): EvaluationItem => ({
    name,
    description,
    comment: 'Комментарий «с кавычками» и "двойными"',
    verdict: 'Зачет',
});

const RESULT: EssayCheckResult = {
    verdict: 'Зачет',
    wordCount: 5,
    summary: 'Итог.',
    requirement: item('Требование', 'Объём'),
    criteria: [
        item('К1', 'Соответствие теме'),
        item('К2', 'Аргументация. Привлечение литературного материала'),
        item('К3', 'Композиция и логика рассуждения'),
        item('К4', 'Качество письменной речи'),
        item('К5', 'Грамотность'),
    ],
    recommendations: ['Совет один', 'Совет два'],
};

describe.skipIf(adminUrl === undefined)('SlonikEssayCheckRepository', () => {
    const dbName = `essay_repo_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
    let client: Client;
    let pool: DatabasePool;
    let repo: SlonikEssayCheckRepository;

    const create = (now: Date = T0, retentionDays = 30): EssayCheck =>
        EssayCheck.create({
            id: randomUUID(),
            topic: EssayTopic.create('Тема сочинения'),
            essay: EssayText.create('Это текст сочинения из пяти слов.\nВторой абзац.'),
            source: 'docx',
            now,
            retentionDays,
        });

    const statusOf = async (
        id: string,
    ): Promise<{ status: string; error_code: string | null } | undefined> =>
        (
            await client.query<{ status: string; error_code: string | null }>(
                'SELECT status, error_code FROM synergy_essay_checks WHERE id = $1',
                [id],
            )
        ).rows[0];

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
        repo = new SlonikEssayCheckRepository(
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
        await client.query('DELETE FROM synergy_essay_checks');
    });

    it('round-trips a queued check', async () => {
        const check = create();
        await repo.save(check);
        const found = await repo.findById(check.id);
        expect(found?.status).toBe('queued');
        expect(found?.topic.value).toBe('Тема сочинения');
        expect(found?.essay.value).toBe(check.essay.value);
        expect(found?.essay.wordCount).toBe(check.essay.wordCount);
        expect(found?.source).toBe('docx');
        expect(found?.result).toBeNull();
        expect(found?.errorCode).toBeNull();
        expect(found?.startedAt).toBeNull();
        expect(found?.createdAt.getTime()).toBe(T0.getTime());
        expect(found?.expiresAt.getTime()).toBe(check.expiresAt.getTime());
    });

    it('returns null for an unknown id', async () => {
        expect(await repo.findById(randomUUID())).toBeNull();
    });

    it('returns null for a malformed id without an SQL error', async () => {
        expect(await repo.findById('not-a-uuid')).toBeNull();
        expect(await repo.findById('')).toBeNull();
        expect(await repo.findById("1' OR '1'='1")).toBeNull();
    });

    it('stores the result as jsonb and restores it as EssayCheckResult', async () => {
        const check = create();
        await repo.save(check);
        check.start(minutes(1));
        check.complete(RESULT, minutes(2));
        await repo.update(check);

        const type = await client.query<{ t: string }>(
            'SELECT jsonb_typeof(result) AS t FROM synergy_essay_checks WHERE id = $1',
            [check.id],
        );
        expect(type.rows[0]?.t).toBe('object');

        const found = await repo.findById(check.id);
        expect(found?.status).toBe('done');
        expect(found?.result).toEqual(RESULT);
        expect(found?.startedAt?.getTime()).toBe(minutes(1).getTime());
        expect(found?.completedAt?.getTime()).toBe(minutes(2).getTime());
    });

    it('reads a legacy result with a requirements array', async () => {
        const check = create();
        await repo.save(check);
        const legacy = {
            ...RESULT,
            requirement: undefined,
            requirements: [
                { ...RESULT.requirement, name: 'Требование №1' },
                {
                    ...RESULT.requirement,
                    name: 'Требование №2',
                    description: 'Самостоятельность',
                    verdict: 'Не проверялось',
                },
            ],
        };
        await client.query(
            "UPDATE synergy_essay_checks SET status = 'done', result = $2::jsonb WHERE id = $1",
            [check.id, JSON.stringify(legacy)],
        );
        const found = await repo.findById(check.id);
        expect(found?.result).toEqual(RESULT);
    });

    it('persists a failed check with its error code', async () => {
        const check = create();
        await repo.save(check);
        check.fail('ESSAY_CHECK_FAILED', minutes(3));
        await repo.update(check);
        const found = await repo.findById(check.id);
        expect(found?.status).toBe('failed');
        expect(found?.errorCode).toBe('ESSAY_CHECK_FAILED');
        expect(found?.result).toBeNull();
    });

    describe('deleteExpired', () => {
        it('deletes only checks with expiresAt <= now and returns the count', async () => {
            const old1 = create(T0, 1);
            const old2 = create(T0, 2);
            const fresh = create(T0, 30);
            for (const c of [old1, old2, fresh]) await repo.save(c);

            const deleted = await repo.deleteExpired(new Date(T0.getTime() + 2 * 86_400_000));
            expect(deleted).toBe(2);
            expect(await repo.findById(old1.id)).toBeNull();
            expect(await repo.findById(old2.id)).toBeNull();
            expect(await repo.findById(fresh.id)).not.toBeNull();
        });

        it('returns 0 when nothing is expired', async () => {
            await repo.save(create());
            expect(await repo.deleteExpired(T0)).toBe(0);
        });
    });

    describe('failStale', () => {
        it('fails stale queued/processing checks and leaves the rest', async () => {
            const staleQueued = create(T0);
            const staleProcessing = create(T0);
            const freshQueued = create(minutes(8));
            const doneOld = create(T0);
            await repo.save(staleQueued);
            await repo.save(staleProcessing);
            await repo.save(freshQueued);
            await repo.save(doneOld);
            staleProcessing.start(minutes(1));
            await repo.update(staleProcessing);
            doneOld.start(minutes(1));
            doneOld.complete(RESULT, minutes(2));
            await repo.update(doneOld);

            const changed = await repo.failStale(minutes(12), 10);
            expect(changed).toBe(2);
            expect(await statusOf(staleQueued.id)).toEqual({
                status: 'failed',
                error_code: 'ESSAY_CHECK_FAILED',
            });
            expect((await statusOf(staleProcessing.id))?.status).toBe('failed');
            expect((await statusOf(freshQueued.id))?.status).toBe('queued');
            expect((await statusOf(doneOld.id))?.status).toBe('done');

            const failed = await repo.findById(staleQueued.id);
            expect(failed?.completedAt?.getTime()).toBe(minutes(12).getTime());
        });

        it('counts processing staleness from started_at, not created_at', async () => {
            const check = create(T0);
            await repo.save(check);
            check.start(minutes(9));
            await repo.update(check);
            expect(await repo.failStale(minutes(12), 10)).toBe(0);
            expect(await repo.failStale(minutes(20), 10)).toBe(1);
        });

        it('update never overwrites a check that is already failed or done', async () => {
            const check = create(T0);
            await repo.save(check);
            const stale = await repo.findById(check.id);
            if (!stale) throw new Error('missing check');
            await repo.failStale(minutes(12), 10);
            stale.start(minutes(12));
            await repo.update(stale);
            stale.complete(RESULT, minutes(13));
            await repo.update(stale);
            const stored = await repo.findById(check.id);
            expect(stored?.status).toBe('failed');
            expect(stored?.result).toBeNull();
        });

        it('returns 0 when nothing is stale', async () => {
            await repo.save(create(T0));
            expect(await repo.failStale(minutes(5), 10)).toBe(0);
        });
    });
});
