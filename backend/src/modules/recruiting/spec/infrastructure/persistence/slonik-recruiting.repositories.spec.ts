import { randomUUID } from 'node:crypto';
import { PinoLogger } from 'nestjs-pino';
import { Client } from 'pg';
import { createPool, type DatabasePool } from 'slonik';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrate } from '../../../../../database/postgres/migrator';
import { TransactionRunner } from '../../../../../database/postgres/transaction-runner';
import { ActiveScreeningExistsError } from '../../../application/errors';
import { ResumeEvaluation } from '../../../domain/resume-evaluation';
import { ResumeVerdict } from '../../../domain/resume-verdict';
import { Screening } from '../../../domain/screening';
import { ScreeningOutcome } from '../../../domain/screening-outcome';
import { SlonikResumeEvaluationRepository } from '../../../infrastructure/persistence/slonik-resume-evaluation.repository';
import { SlonikScreeningRepository } from '../../../infrastructure/persistence/slonik-screening.repository';
import { makeScreening } from '../../support/screening-fixtures';

// Интеграционный тест: нужна PostgreSQL. Без PROGRAMS_ETL_TEST_ADMIN_URL тест пропускается.
const adminUrl = process.env.PROGRAMS_ETL_TEST_ADMIN_URL;

function withDatabase(url: string, database: string): string {
    const parsed = new URL(url);
    parsed.pathname = `/${database}`;
    return parsed.toString();
}

const T0 = new Date('2026-12-09T10:00:00.000Z');
const T1 = new Date('2026-12-09T10:05:00.000Z');

describe.skipIf(adminUrl === undefined)('Slonik recruiting repositories', () => {
    const dbName = `recruiting_repo_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
    let client: Client;
    let pool: DatabasePool;
    let screenings: SlonikScreeningRepository;
    let evaluations: SlonikResumeEvaluationRepository;

    async function createUser(): Promise<string> {
        const result = await client.query<{ id: string }>(
            `INSERT INTO auth_users (login, password_hash) VALUES ($1, 'hash') RETURNING id`,
            [`u_${randomUUID().slice(0, 8)}`],
        );
        return result.rows[0]?.id ?? '';
    }

    async function createChat(ownerId: string): Promise<string> {
        const result = await client.query<{ id: string }>(
            `INSERT INTO chat_session (owner_id, channel) VALUES ($1, 'app') RETURNING id`,
            [ownerId],
        );
        return result.rows[0]?.id ?? '';
    }

    async function load(id: string): Promise<Screening> {
        const found = await screenings.findById(id);
        if (found === null) throw new Error('screening not found');
        return found;
    }

    async function newScreening(ownerId: string, sessionId: string): Promise<Screening> {
        const base = makeScreening({ id: randomUUID(), ownerId, target: 30 });
        return Screening.restore({
            id: base.id,
            number: await screenings.nextNumber(),
            ownerId,
            sessionId,
            plan: base.plan,
            status: base.status,
            outcome: base.outcome,
            counters: base.counters,
            cursor: base.cursor,
            cancelRequested: false,
            createdAt: T0,
            startedAt: null,
            finishedAt: null,
        });
    }

    function evaluation(screeningId: string, resumeId: string, score: number): ResumeEvaluation {
        return ResumeEvaluation.create({
            screeningId,
            resumeId,
            resumeUrl: `https://hh.ru/resume/${resumeId}`,
            verdict: ResumeVerdict.create({
                decision: 'match',
                score,
                summary: 'Подходит.',
                unverifiable: ['образование'],
            }),
            evaluatedAt: T0,
        });
    }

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
        const transactions = new TransactionRunner(
            pool,
            new PinoLogger({ pinoHttp: { level: 'silent' } }),
        );
        screenings = new SlonikScreeningRepository(transactions);
        evaluations = new SlonikResumeEvaluationRepository(transactions);
    }, 60_000);

    afterAll(async () => {
        await pool.end();
        await client.end();
        const admin = new Client({ connectionString: adminUrl });
        await admin.connect();
        await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
        await admin.end();
    }, 60_000);

    it('выдаёт сквозные возрастающие номера', async () => {
        const a = await screenings.nextNumber();
        const b = await screenings.nextNumber();
        expect(b).toBe(a + 1);
    });

    it('сохраняет и восстанавливает задачу вместе с планом и счётчиками', async () => {
        const owner = await createUser();
        const screening = await newScreening(owner, await createChat(owner));
        await screenings.insert(screening);

        screening.start(T1);
        screening.recordPage({
            viewed: 10,
            evaluated: 10,
            matched: 3,
            written: 2,
            pageWasEmpty: false,
        });
        await screenings.save(screening);

        const loaded = await screenings.findById(screening.id);
        expect(loaded?.status).toBe('running');
        expect(loaded?.number).toBe(screening.number);
        expect(loaded?.counters).toMatchObject({
            viewed: 10,
            evaluated: 10,
            matched: 3,
            written: 2,
        });
        expect(loaded?.cursor.nextPage).toBe(1);
        expect(loaded?.startedAt).toEqual(T1);
        expect(loaded?.plan).toEqual(screening.plan);
    });

    it('сохраняет итог: completed с причиной и failed с кодом', async () => {
        const owner = await createUser();
        const screening = await newScreening(owner, await createChat(owner));
        await screenings.insert(screening);
        screening.start(T0);
        screening.finish(ScreeningOutcome.completed('exhausted'), T1);
        await screenings.save(screening);
        const done = await screenings.findById(screening.id);
        expect(done?.outcome).toEqual({ kind: 'completed', reason: 'exhausted' });
        expect(done?.finishedAt).toEqual(T1);

        const other = await newScreening(owner, await createChat(owner));
        await screenings.insert(other);
        other.fail('hh_daily_limit', T1);
        await screenings.save(other);
        expect((await screenings.findById(other.id))?.outcome).toEqual({
            kind: 'failed',
            code: 'hh_daily_limit',
        });
    });

    it('чужая задача неотличима от отсутствующей', async () => {
        const owner = await createUser();
        const stranger = await createUser();
        const screening = await newScreening(owner, await createChat(owner));
        await screenings.insert(screening);

        expect(await screenings.findOwned(screening.id, owner)).not.toBeNull();
        expect(await screenings.findOwned(screening.id, stranger)).toBeNull();
        expect(await screenings.findOwnedByNumber(screening.number, owner)).not.toBeNull();
        expect(await screenings.findOwnedByNumber(screening.number, stranger)).toBeNull();
        expect((await screenings.findLatestOwned(owner))?.id).toBe(screening.id);
        expect(await screenings.findLatestOwned(stranger)).toBeNull();
    });

    it('допускает одну активную задачу на владельца и сообщает её номер', async () => {
        const owner = await createUser();
        const chat = await createChat(owner);
        const first = await newScreening(owner, chat);
        await screenings.insert(first);
        expect((await screenings.findActiveOwned(owner))?.id).toBe(first.id);

        const second = await newScreening(owner, chat);
        await expect(screenings.insert(second)).rejects.toMatchObject({
            constructor: ActiveScreeningExistsError,
            number: first.number,
        });

        first.fail('internal', T1);
        await screenings.save(first);
        expect(await screenings.findActiveOwned(owner)).toBeNull();
        await screenings.insert(second);
        expect((await screenings.findActiveOwned(owner))?.id).toBe(second.id);
    });

    it('перечисляет все активные задачи для восстановления после перезапуска', async () => {
        const owner = await createUser();
        const screening = await newScreening(owner, await createChat(owner));
        await screenings.insert(screening);
        const active = await screenings.findAllActive();
        expect(active.map((item) => item.id)).toContain(screening.id);
    });

    it('сохраняет флаг отмены', async () => {
        const owner = await createUser();
        const screening = await newScreening(owner, await createChat(owner));
        await screenings.insert(screening);
        screening.start(T0);
        screening.requestCancel(T1);
        await screenings.save(screening);
        expect((await screenings.findById(screening.id))?.cancelRequested).toBe(true);
    });

    it('конечный статус не откатывается устаревшим save', async () => {
        const owner = await createUser();
        const screening = await newScreening(owner, await createChat(owner));
        await screenings.insert(screening);
        screening.start(T0);
        await screenings.save(screening);
        const stale = await load(screening.id);
        screening.finish(ScreeningOutcome.completed('target_reached'), T1);
        expect(await screenings.save(screening)).toBe(true);

        expect(await screenings.save(stale)).toBe(false);
        expect((await screenings.findById(screening.id))?.status).toBe('completed');
        expect(await screenings.markCancelRequested(screening.id)).toBe(false);
    });

    it('отмена queued не затирает уже запущенную задачу, флаг отмены не теряет счётчики', async () => {
        const owner = await createUser();
        const screening = await newScreening(owner, await createChat(owner));
        await screenings.insert(screening);
        const stale = await load(screening.id);
        screening.start(T0);
        screening.recordPage({
            viewed: 10,
            evaluated: 10,
            matched: 2,
            written: 2,
            pageWasEmpty: false,
        });
        await screenings.save(screening);

        stale.requestCancel(T1);
        expect(await screenings.saveCancelledFromQueued(stale)).toBe(false);
        expect(await screenings.markCancelRequested(screening.id)).toBe(true);

        const loaded = await load(screening.id);
        expect(loaded.status).toBe('running');
        expect(loaded.cancelRequested).toBe(true);
        expect(loaded.counters).toMatchObject({ viewed: 10, written: 2 });
        // Шаг воркера с локальным cancelRequested=false флаг не сбрасывает.
        await screenings.save(screening);
        expect((await screenings.findById(screening.id))?.cancelRequested).toBe(true);
    });

    describe('оценки резюме', () => {
        async function inserted(): Promise<Screening> {
            const owner = await createUser();
            const screening = await newScreening(owner, await createChat(owner));
            await screenings.insert(screening);
            return screening;
        }

        it('игнорирует повторную вставку (screening, resume)', async () => {
            const screening = await inserted();
            await evaluations.insertMany([
                evaluation(screening.id, 'r1', 5),
                evaluation(screening.id, 'r2', 6),
            ]);
            await evaluations.insertMany([evaluation(screening.id, 'r1', 9)]);

            const known = await evaluations.evaluatedIds(screening.id, ['r1', 'r2', 'r3']);
            expect([...known].sort()).toEqual(['r1', 'r2']);
            expect((await evaluations.findByResume(screening.id, 'r1'))?.verdict.score).toBe(5);
        });

        it('сохраняет вердикт целиком и находит резюме', async () => {
            const screening = await inserted();
            await evaluations.insertMany([evaluation(screening.id, 'r1', 7)]);
            const found = await evaluations.findByResume(screening.id, 'r1');
            expect(found?.verdict).toMatchObject({
                decision: 'match',
                score: 7,
                summary: 'Подходит.',
                unverifiable: ['образование'],
            });
            expect(found?.resumeUrl).toBe('https://hh.ru/resume/r1');
            expect(found?.isWritten).toBe(false);
            expect(await evaluations.findByResume(screening.id, 'nope')).toBeNull();
        });

        it('помечает записанные и отдаёт топ записанных по баллу', async () => {
            const screening = await inserted();
            await evaluations.insertMany([
                evaluation(screening.id, 'r1', 3),
                evaluation(screening.id, 'r2', 9),
                evaluation(screening.id, 'r3', 6),
                evaluation(screening.id, 'r4', 10),
            ]);
            await evaluations.markWritten(screening.id, ['r1', 'r2', 'r3'], T1);

            const top = await evaluations.topWritten(screening.id, 2);
            expect(top.map((item) => item.resumeId)).toEqual(['r2', 'r3']);
            expect(top[0]?.writtenAt).toEqual(T1);
        });

        it('отдаёт подошедшие незаписанные, без отказов и уже записанных', async () => {
            const screening = await inserted();
            const rejected = ResumeEvaluation.create({
                screeningId: screening.id,
                resumeId: 'r9',
                resumeUrl: 'https://hh.ru/resume/r9',
                verdict: ResumeVerdict.create({
                    decision: 'reject',
                    score: 2,
                    summary: 'Не подходит.',
                    unverifiable: [],
                }),
                evaluatedAt: T0,
            });
            await evaluations.insertMany([
                evaluation(screening.id, 'r2', 5),
                evaluation(screening.id, 'r1', 8),
                evaluation(screening.id, 'r3', 6),
                rejected,
            ]);
            await evaluations.markWritten(screening.id, ['r3'], T1);

            const pending = await evaluations.findUnwrittenMatches(screening.id);
            expect(pending.map((item) => item.resumeId)).toEqual(['r1', 'r2']);
        });

        it('пустые списки не ломают запросы', async () => {
            const screening = await inserted();
            await evaluations.insertMany([]);
            await evaluations.markWritten(screening.id, [], T1);
            expect((await evaluations.evaluatedIds(screening.id, [])).size).toBe(0);
        });
    });
});
