import { randomUUID } from 'node:crypto';
import { PinoLogger } from 'nestjs-pino';
import { Client } from 'pg';
import { createPool, type DatabasePool } from 'slonik';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrate } from '../../../../database/postgres/migrator';
import { TransactionRunner } from '../../../../database/postgres/transaction-runner';
import { GroupChatTransientError } from '../../../telegram/contracts/group-chat-messenger';
import { BuildPersonalReportUseCase } from '../../application/personal-report/build-personal-report.use-case';
import { DeliverPersonalReportUseCase } from '../../application/personal-report/deliver-personal-report.use-case';
import type { PersonalReportSettingsPort } from '../../application/personal-report/personal-report-settings.port';
import { RunPersonalReportsUseCase } from '../../application/personal-report/run-personal-reports.use-case';
import type { PersonalRunResult } from '../../application/personal-report/run-personal-reports.use-case';
import type { GroupChatMessage } from '../../../telegram/contracts/group-chat-messenger';
import { SendTestPersonalReportUseCase } from '../../application/personal-report/send-test-personal-report.use-case';
import type { OrgEmployee } from '../../domain/analytics/org-snapshot';
import { knownEmployeeKeys } from '../../infrastructure/persistence/analytics/analytics-lookup.query';
import { EmployeeMistakesQuery } from '../../infrastructure/persistence/personal-report/employee-mistakes.query';
import { EmployeeScoreQuery } from '../../infrastructure/persistence/personal-report/employee-score.query';
import { PersonalReportRepository } from '../../infrastructure/persistence/personal-report/personal-report.repository';
import {
    FakeGroupChatMessenger,
    FakeMistakePhrasing,
    FakeOrgStructure,
    FakeTelegramRecipientLookup,
    FixedClock,
    makeOrgSnapshot,
    makePersonalReportSettings,
} from '../support/personal-report/in-memory-personal-report-doubles';

// Сквозной тест на реальной БД. Без PROGRAMS_ETL_TEST_ADMIN_URL тест пропускается.
const adminUrl = process.env.PROGRAMS_ETL_TEST_ADMIN_URL;

function withDatabase(url: string, database: string): string {
    const parsed = new URL(url);
    parsed.pathname = `/${database}`;
    return parsed.toString();
}

/** Момент формирования отчёта: 09:00 МСК указанной даты. */
const at = (date: string): Date => new Date(`${date}T09:00:00+03:00`);

const MAIN = 2462;
const MAIN_ID = String(MAIN);
const DEPT = 'dept-1';
const HEAD = '00000000-0000-4000-8000-000000000001';
const TEST_CHAT = -100n;
const HEAD_CHAT = 777n;

const employee = (
    userId: string,
    fullName: string,
    email: string | null,
    departmentId: string,
): OrgEmployee => ({ userId, fullName, email, departmentId, isActive: true });

describe.skipIf(adminUrl === undefined)('Личный отчёт РОПу (сквозной)', () => {
    const dbName = `personal_report_e2e_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
    let client: Client;
    let pool: DatabasePool;
    let messenger: FakeGroupChatMessenger;
    let clock: FixedClock;
    let telegram: FakeTelegramRecipientLookup;
    let phrasing: FakeMistakePhrasing;
    let settings: {
        -readonly [K in keyof PersonalReportSettingsPort]: PersonalReportSettingsPort[K];
    };
    let run: RunPersonalReportsUseCase;
    let sendTest: SendTestPersonalReportUseCase;
    let nextId = 1;

    const seedCall = async (
        day: string,
        manager: string,
        score: number,
        mistakeMetric?: number,
    ): Promise<void> => {
        const id = nextId++;
        await client.query(
            `INSERT INTO vocal_ai_calls (call_id, project_id, total_score, max_score, call_created_at, manager_external_id)
             VALUES ($1, '515', 0, 100, $2, $3)`,
            [id, `${day}T12:00:00+03:00`, manager],
        );
        await client.query(
            `INSERT INTO vocal_ai_call_group_scores (call_id, group_id, score_sum, score_sum_max)
             VALUES ($1, $2, $3, 10)`,
            [id, MAIN, score],
        );
        if (mistakeMetric !== undefined) {
            await client.query(
                `INSERT INTO vocal_ai_call_metric_scores
                    (call_id, metric_id, metric_group_id, score_value, max_score, reason, is_exception)
                 VALUES ($1, $2, $3, 0, 5, 'не уточнил бюджет', false)`,
                [id, mistakeMetric, MAIN],
            );
        }
    };

    const runOn = async (
        date: string,
        send = true,
    ): Promise<{ result: PersonalRunResult; sent: GroupChatMessage[] }> => {
        clock.current = at(date);
        const before = messenger.sent.length;
        const results = await run.execute({ formedAt: at(date), send });
        return { result: results[0], sent: messenger.sent.slice(before) };
    };

    const stored = async (date: string): Promise<Record<string, unknown> | undefined> => {
        const { rows } = await client.query(
            `SELECT status, failure_reason, sent_parts, array_length(parts, 1) AS parts_count
             FROM vocal_ai_personal_reports WHERE report_date = $1 AND department_id = $2`,
            [date, DEPT],
        );
        return rows[0] as Record<string, unknown> | undefined;
    };

    const countRows = async (): Promise<number> => {
        const { rows } = await client.query(
            `SELECT (SELECT COUNT(*) FROM vocal_ai_personal_reports)
                  + (SELECT COUNT(*) FROM vocal_ai_personal_report_employees) AS n`,
        );
        return Number((rows[0] as { n: string }).n);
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
        await client.query(
            `INSERT INTO vocal_ai_projects (project_id, title) VALUES ('515', '515')`,
        );
        await client.query(
            `INSERT INTO vocal_ai_metric_groups (group_id, project_id, name) VALUES (${MAIN_ID}, '515', 'Основные')`,
        );
        await client.query(
            `INSERT INTO vocal_ai_metrics (metric_id, project_id, group_id, title)
             VALUES (1, '515', ${MAIN_ID}, 'Потребности')`,
        );

        const logger = new PinoLogger({ pinoHttp: { level: 'silent' } });
        const log = logger;
        const transactions = new TransactionRunner(pool, logger);
        const repo = new PersonalReportRepository(transactions);
        const org = new FakeOrgStructure(
            makeOrgSnapshot(
                [
                    { id: 'dept-0', name: 'Дирекция', headUserId: null, parentId: null },
                    { id: DEPT, name: 'Отдел продаж', headUserId: HEAD, parentId: 'dept-0' },
                ],
                [
                    employee(HEAD, 'Руководитель', 'head@x.ru', 'dept-0'),
                    employee('u-a', 'Анна Иванова', 'anna@x.ru', DEPT),
                    employee('u-b', 'Борис Петров', 'boris@x.ru', DEPT),
                    employee('u-c', 'Сергей Без Почты', null, DEPT),
                ],
            ),
        );
        messenger = new FakeGroupChatMessenger();
        clock = new FixedClock(at('2026-12-15'));
        telegram = new FakeTelegramRecipientLookup();
        phrasing = new FakeMistakePhrasing();
        settings = makePersonalReportSettings({
            recipientUserIds: new Set([HEAD]),
            testChatId: TEST_CHAT,
        });
        const build = new BuildPersonalReportUseCase(
            org,
            { knownEmployeeKeys: (keys, projectId) => knownEmployeeKeys(pool, keys, projectId) },
            new EmployeeScoreQuery(transactions),
            new EmployeeMistakesQuery(transactions),
            repo,
            phrasing,
            settings,
            log,
        );
        const deliver = new DeliverPersonalReportUseCase(
            repo,
            org,
            telegram,
            messenger,
            settings,
            clock,
            log,
        );
        run = new RunPersonalReportsUseCase(org, build, deliver, repo, settings, clock, log);
        sendTest = new SendTestPersonalReportUseCase(build, messenger, settings, log);

        // Пн 14 дек: оба сотрудника. Вт 15 дек: только Анна. Ср 16: никого. Чт 17: обе. Вс 20: никого. Пн 21: обе.
        await seedCall('2026-12-14', 'anna@x.ru', 7, 1);
        await seedCall('2026-12-14', 'boris@x.ru', 6);
        await seedCall('2026-12-15', 'anna@x.ru', 8);
        await seedCall('2026-12-17', 'anna@x.ru', 9, 1);
        await seedCall('2026-12-17', 'boris@x.ru', 8);
        await seedCall('2026-12-21', 'anna@x.ru', 5, 1);
        await seedCall('2026-12-21', 'boris@x.ru', 4, 1);
    }, 120_000);

    afterAll(async () => {
        await pool.end();
        await client.end();
        const admin = new Client({ connectionString: adminUrl });
        await admin.connect();
        await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
        await admin.end();
    });

    it('15 декабря: руководитель не привязан — skipped/not_linked, снимки сохранены', async () => {
        const { result, sent } = await runOn('2026-12-15');
        expect(result).toMatchObject({ departmentId: DEPT, outcome: 'skipped', status: 'skipped' });
        expect(sent).toHaveLength(0);
        expect(await stored('2026-12-15')).toMatchObject({
            status: 'skipped',
            failure_reason: 'not_linked',
        });
        const { rows } = await client.query(
            `SELECT employee_key FROM vocal_ai_personal_report_employees
             WHERE report_date = '2026-12-15' ORDER BY employee_key`,
        );
        expect(rows.map((r: { employee_key: string }) => r.employee_key)).toEqual([
            'anna@x.ru',
            'boris@x.ru',
        ]);
    });

    it('16 декабря: после привязки уходит сообщение с изменениями к 15-му', async () => {
        telegram.links.set(HEAD, { chatId: HEAD_CHAT, notificationsEnabled: true });
        const { result, sent } = await runOn('2026-12-16');
        expect(result).toMatchObject({ outcome: 'sent', status: 'sent' });
        expect(sent).toHaveLength(1);
        expect(sent[0].chatId).toBe(HEAD_CHAT);
        const html = sent[0].html;
        expect(html).toContain('Анна Иванова');
        // Борис не работал 15-го — в сообщении его нет; сотрудник без email указан среди отсутствующих.
        expect(html).not.toContain('Борис Петров');
        expect(html).toContain('Нет в отчёте');
        expect(html).toContain('Сергей Без Почты');
        // База — снимок вчерашней даты, поэтому «к …» не пишется; дельта есть.
        expect(html).not.toContain('дек.)');
        expect(html).toMatch(/\([+−]\d/);
        expect(phrasing.phrase).toHaveBeenCalledTimes(0);
    });

    it('повтор запуска не шлёт второе сообщение и не вызывает LLM', async () => {
        const phraseCalls = phrasing.phrase.mock.calls.length;
        const { result, sent } = await runOn('2026-12-16');
        expect(result.outcome).toBe('already_handled');
        expect(sent).toHaveLength(0);
        expect(phrasing.phrase.mock.calls.length).toBe(phraseCalls);
    });

    it('18 декабря: вернувшийся сотрудник сравнивается со снимком 15-го «к 15 дек.»', async () => {
        const { result, sent } = await runOn('2026-12-18');
        expect(result.outcome).toBe('sent');
        const html = sent.map((m) => m.html).join('\n');
        expect(html).toContain('Борис Петров');
        expect(html).toContain('к 15 дек.');
        // Анна: база — снимок 16-го, это не «вчера» (17-е) по МСК, но ближайший снимок виден как «к 16 дек.»
        expect(html).toContain('к 16 дек.');
    });

    it('понедельник без воскресных звонков: no_calls, сообщение не уходит', async () => {
        const { result, sent } = await runOn('2026-12-21');
        expect(result).toMatchObject({ outcome: 'no_calls', status: 'skipped' });
        expect(sent).toHaveLength(0);
        expect(await stored('2026-12-21')).toMatchObject({
            status: 'skipped',
            failure_reason: 'no_calls',
            parts_count: null,
        });
    });

    it('временная ошибка на второй части: повтор шлёт только её', async () => {
        settings.messageMaxChars = 300;
        // 22 дек: звонки 21-го у обоих, части делятся по сотрудникам.
        let calls = 0;
        const original = messenger.send.getMockImplementation();
        messenger.send.mockImplementation(async (message) => {
            calls += 1;
            if (calls === 2) throw new GroupChatTransientError('429', 5_000);
            return original?.(message) ?? { messageId: 1n };
        });
        const first = await runOn('2026-12-22');
        expect(first.result.outcome).toBe('retry_later');
        expect(first.result.retryAfterMs).toBe(5_000);
        expect(first.sent).toHaveLength(1);
        expect(await stored('2026-12-22')).toMatchObject({ status: 'pending', sent_parts: 1 });
        const firstPart = first.sent[0].html;

        const second = await runOn('2026-12-22');
        expect(second.result.outcome).toBe('sent');
        expect(second.sent).toHaveLength(1);
        expect(second.sent[0].html).not.toBe(firstPart);
        expect(await stored('2026-12-22')).toMatchObject({ status: 'sent', sent_parts: 2 });
    });

    it('send-test без chatId уходит в тестовый чат и ничего не сохраняет', async () => {
        const rowsBefore = await countRows();
        const before = messenger.sent.length;
        const result = await sendTest.execute({
            departmentId: DEPT,
            formedAt: at('2026-12-22'),
            dryRun: false,
            llm: false,
            debug: false,
        });
        expect(result.failureReason).toBeNull();
        expect(result.outcome).toBe('sent');
        const delivered = messenger.sent.slice(before);
        expect(delivered.length).toBeGreaterThan(0);
        expect(delivered.every((m) => m.chatId === TEST_CHAT)).toBe(true);
        expect(await countRows()).toBe(rowsBefore);
    });
});
