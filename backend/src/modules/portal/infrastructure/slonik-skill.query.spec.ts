import { randomUUID } from 'node:crypto';
import { PinoLogger } from 'nestjs-pino';
import { Client } from 'pg';
import { createPool, type DatabasePool } from 'slonik';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { migrate } from '../../../database/postgres/migrator';
import { TransactionRunner } from '../../../database/postgres/transaction-runner';
import { SlonikSkillQuery } from './slonik-skill.query';

// Интеграционный тест: нужна PostgreSQL. Без PROGRAMS_ETL_TEST_ADMIN_URL тест пропускается.
const adminUrl = process.env.PROGRAMS_ETL_TEST_ADMIN_URL;

function withDatabase(url: string, database: string): string {
    const parsed = new URL(url);
    parsed.pathname = `/${database}`;
    return parsed.toString();
}

describe.skipIf(adminUrl === undefined)('SlonikSkillQuery', () => {
    const dbName = `portal_skillq_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
    let client: Client;
    let pool: DatabasePool;
    let query: SlonikSkillQuery;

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
        query = new SlonikSkillQuery(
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

    async function addAgent(name: string, archived = false): Promise<string> {
        const id = randomUUID();
        await client.query(
            'INSERT INTO portal_agents (id, slug, name, archived_at) VALUES ($1, $2, $3, $4)',
            [id, `slug-${id.slice(0, 8)}`, name, archived ? new Date() : null],
        );
        return id;
    }

    async function addSkill(
        agentId: string,
        name: string,
        status: string,
        changedAtSec = 0,
        archived = false,
    ): Promise<string> {
        const id = randomUUID();
        const changedAt = new Date(Date.UTC(2026, 0, 1, 0, 0, changedAtSec));
        await client.query(
            `INSERT INTO portal_skills (id, agent_id, name, status, status_changed_at, launched_at, archived_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7)`,
            [
                id,
                agentId,
                name,
                status,
                changedAt,
                status === 'launched' ? changedAt : null,
                archived ? new Date() : null,
            ],
        );
        return id;
    }

    async function addAcceptedRequest(skillId: string, decision = 'accepted'): Promise<void> {
        const userId = randomUUID();
        await client.query(
            'INSERT INTO auth_users (id, login, password_hash, is_active) VALUES ($1, $2, $3, true)',
            [userId, `u-${userId.slice(0, 8)}`, '$argon2id$fake'],
        );
        const accepted = decision === 'accepted';
        await client.query(
            `INSERT INTO portal_requests
               (author_id, title, current_process, frequency_count, frequency_period,
                minutes_per_run, people_count, decision, skill_id, reviewer_id, taken_at, reject_reason)
             VALUES ($1, 't', 'd', 1, 'day', 5, 1, $2, $3, $4, now(), $5)`,
            [userId, decision, accepted ? skillId : null, userId, accepted ? null : 'нет'],
        );
    }

    beforeEach(async () => {
        await client.query('DELETE FROM portal_requests');
        await client.query('DELETE FROM portal_skills');
        await client.query('DELETE FROM portal_agents');
        await client.query('DELETE FROM auth_users');
    });

    describe('findVisibleView', () => {
        it('возвращает видимый навык', async () => {
            const agent = await addAgent('Агент');
            const id = await addSkill(agent, 'Навык', 'in_dev');
            const view = await query.findVisibleView(id);
            expect(view?.id).toBe(id);
            expect(view?.agent.name).toBe('Агент');
        });

        it('null для несуществующего навыка', async () => {
            expect(await query.findVisibleView(randomUUID())).toBeNull();
        });

        it('null для архивного навыка', async () => {
            const agent = await addAgent('Агент');
            const id = await addSkill(agent, 'Навык', 'planned', 0, true);
            expect(await query.findVisibleView(id)).toBeNull();
        });

        it('null для навыка архивного агента', async () => {
            const agent = await addAgent('Агент', true);
            const id = await addSkill(agent, 'Навык', 'planned');
            expect(await query.findVisibleView(id)).toBeNull();
        });

        it('findView по-прежнему видит архивные', async () => {
            const archivedAgent = await addAgent('Архивный', true);
            const a = await addSkill(archivedAgent, 'А', 'planned');
            const agent = await addAgent('Агент');
            const b = await addSkill(agent, 'Б', 'planned', 0, true);
            expect((await query.findView(a))?.id).toBe(a);
            expect((await query.findView(b))?.id).toBe(b);
        });
    });

    describe('listAll', () => {
        it('без архивных навыков и навыков архивных агентов', async () => {
            const agent = await addAgent('Агент');
            const archivedAgent = await addAgent('Архивный', true);
            const visible = await addSkill(agent, 'Виден', 'planned');
            await addSkill(agent, 'Архив', 'planned', 0, true);
            await addSkill(archivedAgent, 'Агент в архиве', 'planned');
            expect((await query.listAll()).map((s) => s.id)).toEqual([visible]);
        });

        it('порядок: агент по имени, статус по жизненному циклу, смена статуса новые первыми', async () => {
            const b = await addAgent('Б-агент');
            const a = await addAgent('А-агент');
            const bLaunched = await addSkill(b, 'b1', 'launched', 1);
            const aLaunched = await addSkill(a, 'a1', 'launched', 1);
            const aRework = await addSkill(a, 'a2', 'rework', 1);
            const aPlannedOld = await addSkill(a, 'a3', 'planned', 1);
            const aPlannedNew = await addSkill(a, 'a4', 'planned', 5);
            const aTesting = await addSkill(a, 'a5', 'testing', 1);
            const aInDev = await addSkill(a, 'a6', 'in_dev', 1);
            expect((await query.listAll()).map((s) => s.id)).toEqual([
                aPlannedNew,
                aPlannedOld,
                aInDev,
                aTesting,
                aRework,
                aLaunched,
                bLaunched,
            ]);
        });

        it('без LIMIT: возвращает больше страницы', async () => {
            const agent = await addAgent('Агент');
            for (let i = 0; i < 60; i += 1) await addSkill(agent, `s${String(i)}`, 'planned', i);
            expect(await query.listAll()).toHaveLength(60);
        });

        it('linkedRequestCount не считает отклонённые заявки', async () => {
            const agent = await addAgent('Агент');
            const skill = await addSkill(agent, 'Навык', 'launched');
            await addAcceptedRequest(skill);
            await addAcceptedRequest(skill);
            await addAcceptedRequest(skill, 'rejected');
            const [view] = await query.listAll();
            expect(view.linkedRequestCount).toBe(2);
        });
    });
});
