import { randomUUID } from 'node:crypto';
import { PinoLogger } from 'nestjs-pino';
import { Client } from 'pg';
import { createPool, type DatabasePool } from 'slonik';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrate } from '../../../../database/postgres/migrator';
import { TransactionRunner } from '../../../../database/postgres/transaction-runner';
import { SendDailyQualityReportUseCase } from '../../application/quality-report/send-daily-quality-report.use-case';
import { DailyQualityReportRepository } from '../../infrastructure/persistence/quality-report/daily-quality-report.repository';
import { QualityScoreQuery } from '../../infrastructure/persistence/quality-report/quality-score.query';
import {
    FakeGroupChatMessenger,
    FixedClock,
    makeQualityReportSettings,
} from '../support/quality-report/in-memory-quality-report-doubles';

// Сквозной тест на реальной БД. Без PROGRAMS_ETL_TEST_ADMIN_URL тест пропускается.
const adminUrl = process.env.PROGRAMS_ETL_TEST_ADMIN_URL;

function withDatabase(url: string, database: string): string {
    const parsed = new URL(url);
    parsed.pathname = `/${database}`;
    return parsed.toString();
}

/** Момент формирования отчёта: 09:00 МСК указанной даты. */
const at = (date: string): Date => new Date(`${date}T09:00:00+03:00`);

describe.skipIf(adminUrl === undefined)('Ежедневный отчёт качества (сквозной)', () => {
    const dbName = `quality_report_e2e_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
    let client: Client;
    let pool: DatabasePool;
    let messenger: FakeGroupChatMessenger;
    let clock: FixedClock;
    let useCase: SendDailyQualityReportUseCase;
    let useCaseWithoutChat: SendDailyQualityReportUseCase;
    let nextId = 1;

    const seed = async (
        createdAt: string,
        total: number,
        field3: string,
        project = '515',
    ): Promise<number> => {
        await client.query(
            `INSERT INTO vocal_ai_projects (project_id, title) VALUES ($1, $1) ON CONFLICT DO NOTHING`,
            [project],
        );
        await client.query(
            `INSERT INTO vocal_ai_metric_groups (group_id, project_id, name)
             VALUES ($1, $2, 'Основные критерии') ON CONFLICT DO NOTHING`,
            [project === '515' ? 2462 : 9999, project],
        );
        const id = nextId++;
        await client.query(
            `INSERT INTO vocal_ai_calls (call_id, project_id, total_score, max_score, call_created_at, field3)
             VALUES ($1, $2, 0, 10, $3, $4)`,
            [id, project, createdAt, field3],
        );
        await client.query(
            `INSERT INTO vocal_ai_call_group_scores (call_id, group_id, score_sum, score_sum_max)
             VALUES ($1, $2, $3, 10)`,
            [id, project === '515' ? 2462 : 9999, total],
        );
        return id;
    };

    const run = async (
        date: string,
        target = useCase,
    ): Promise<{ outcome: string; html: string | undefined }> => {
        const formedAt = at(date);
        clock.current = formedAt;
        const before = messenger.sent.length;
        const { outcome } = await target.execute({ formedAt });
        return {
            outcome,
            html: messenger.sent.length > before ? messenger.sent.at(-1)?.html : undefined,
        };
    };

    const stored = async (date: string): Promise<Record<string, unknown>> => {
        const { rows } = await client.query(
            `SELECT company_score::float8 AS company_score, status, failure_reason, message_id::text AS message_id
             FROM vocal_ai_quality_reports WHERE report_date = $1`,
            [date],
        );
        return rows[0] as Record<string, unknown>;
    };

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
        const logger = new PinoLogger({ pinoHttp: { level: 'silent' } });
        const transactions = new TransactionRunner(pool, logger);
        const reports = new DailyQualityReportRepository(transactions);
        const scores = new QualityScoreQuery(transactions);
        messenger = new FakeGroupChatMessenger();
        clock = new FixedClock(at('2026-12-07'));
        useCase = new SendDailyQualityReportUseCase(
            reports,
            scores,
            messenger,
            makeQualityReportSettings(),
            clock,
            logger,
        );
        useCaseWithoutChat = new SendDailyQualityReportUseCase(
            reports,
            scores,
            messenger,
            makeQualityReportSettings({ chatId: null }),
            clock,
            logger,
        );
    }, 120_000);

    afterAll(async () => {
        await pool.end();
        await client.end();
        const admin = new Client({ connectionString: adminUrl });
        await admin.connect();
        await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
        await admin.end();
    });

    it('отправляет, сравнивает с сохранённым днём, не дублирует и закрывает месяц', async () => {
        // 1-6 декабря: отдел 10 — 80%, отдел 12 — 60%; звонки другого проекта не учитываются.
        await seed('2026-12-02T12:00:00+03:00', 8, '10');
        const reratedId = await seed('2026-12-03T12:00:00+03:00', 6, '12');
        await seed('2026-12-04T12:00:00+03:00', 6, '12');
        await seed('2026-12-04T12:00:00+03:00', 1, '10', '999');

        // 7 декабря: базы нет — без скобок и значков.
        const first = await run('2026-12-07');
        expect(first.outcome).toBe('sent');
        expect(first.html).toContain('Общая оценка по компании: 66,7%');
        expect(first.html).not.toMatch(/\([+−0]/);
        expect(first.html).not.toContain('Лучший рост');
        expect(first.html).not.toContain('Итог за');
        const day7 = await stored('2026-12-07');
        expect(day7.status).toBe('sent');
        expect(day7.message_id).toBe('100');

        // Между днями: звонок переоценён, пришли новые.
        await client.query(
            'UPDATE vocal_ai_call_group_scores SET score_sum = 9 WHERE call_id = $1',
            [reratedId],
        );
        await seed('2026-12-07T10:00:00+03:00', 9, '10');

        // 8 декабря: сравнение с сохранённым 7-м, значки есть.
        const second = await run('2026-12-08');
        expect(second.outcome).toBe('sent');
        expect(second.html).toContain('Общая оценка по компании: 80,0% (+13,3%)');
        expect(second.html).toContain('🟢');
        expect(second.html).toContain('Лучший рост');
        expect((await stored('2026-12-07')).company_score).toBe(66.7);

        // Повторный запуск 8-го: второго сообщения нет.
        const sentBefore = messenger.sent.length;
        const repeat = await run('2026-12-08');
        expect(repeat.outcome).toBe('already_handled');
        expect(messenger.sent).toHaveLength(sentBefore);

        // 31 декабря и 1 января: итог за декабрь со сравнением с 31-м.
        await seed('2026-12-20T12:00:00+03:00', 5, '12');
        expect((await run('2026-12-31')).outcome).toBe('sent');
        await seed('2026-12-31T12:00:00+03:00', 10, '10');
        const january1 = await run('2027-01-01');
        expect(january1.outcome).toBe('sent');
        expect(january1.html).toContain('Итог за декабрь 2026');
        expect(january1.html).toMatch(/Общая оценка по компании: \d+,\d% \([+−]\d+,\d%\)/);

        // 2 января: новый месяц, базы нет — без изменений.
        await seed('2027-01-01T12:00:00+03:00', 7, '10');
        const january2 = await run('2027-01-02');
        expect(january2.outcome).toBe('sent');
        expect(january2.html).toContain('Общая оценка по компании: 70,0%');
        expect(january2.html).not.toMatch(/\([+−0]/);
        expect(january2.html).not.toContain('Итог за');
    });

    it('без chatId сохраняет результат со статусом skipped и ничего не шлёт', async () => {
        await seed('2027-01-02T12:00:00+03:00', 7, '10');
        const sentBefore = messenger.sent.length;
        const result = await run('2027-01-03', useCaseWithoutChat);
        expect(result.outcome).toBe('skipped');
        expect(messenger.sent).toHaveLength(sentBefore);
        const row = await stored('2027-01-03');
        expect(row.status).toBe('skipped');
        expect(row.failure_reason).toBe('not_configured');
        expect(row.company_score).not.toBeNull();
    });
});
