import { randomUUID } from 'node:crypto';
import { PinoLogger } from 'nestjs-pino';
import { Client } from 'pg';
import { createPool, type DatabasePool } from 'slonik';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { migrate } from '../../../database/postgres/migrator';
import { TransactionRunner } from '../../../database/postgres/transaction-runner';
import { SlonikRequestQuery } from './slonik-request.query';

// Интеграционный тест: нужна PostgreSQL. Без PROGRAMS_ETL_TEST_ADMIN_URL тест пропускается.
const adminUrl = process.env.PROGRAMS_ETL_TEST_ADMIN_URL;

function withDatabase(url: string, database: string): string {
    const parsed = new URL(url);
    parsed.pathname = `/${database}`;
    return parsed.toString();
}

describe.skipIf(adminUrl === undefined)('SlonikRequestQuery.listLinkedToSkill', () => {
    const dbName = `portal_reqq_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
    let client: Client;
    let pool: DatabasePool;
    let query: SlonikRequestQuery;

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
        query = new SlonikRequestQuery(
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

    async function addUser(login: string, name?: [string, string, string]): Promise<string> {
        const id = randomUUID();
        await client.query(
            'INSERT INTO auth_users (id, login, password_hash, is_active) VALUES ($1, $2, $3, true)',
            [id, login, '$argon2id$fake'],
        );
        if (name !== undefined) {
            await client.query(
                'INSERT INTO auth_user_profiles (user_id, last_name, first_name, middle_name) VALUES ($1, $2, $3, $4)',
                [id, name[0], name[1], name[2]],
            );
        }
        return id;
    }

    async function addSkill(): Promise<string> {
        const agentId = randomUUID();
        await client.query('INSERT INTO portal_agents (id, slug, name) VALUES ($1, $2, $3)', [
            agentId,
            `slug-${agentId.slice(0, 8)}`,
            `Агент ${agentId.slice(0, 8)}`,
        ]);
        const id = randomUUID();
        await client.query(
            `INSERT INTO portal_skills (id, agent_id, name, status) VALUES ($1, $2, 'Навык', 'planned')`,
            [id, agentId],
        );
        return id;
    }

    async function addRequest(
        authorId: string,
        title: string,
        createdAtSec: number,
        skillId: string | null,
    ): Promise<string> {
        const id = randomUUID();
        const accepted = skillId !== null;
        await client.query(
            `INSERT INTO portal_requests
               (id, author_id, title, current_process, frequency_count, frequency_period,
                minutes_per_run, people_count, decision, skill_id, reviewer_id, taken_at,
                reject_reason, created_at)
             VALUES ($1, $2, $3, 'd', 1, 'day', 5, 1, $4, $5, $2, now(), $6, $7)`,
            [
                id,
                authorId,
                title,
                accepted ? 'accepted' : 'rejected',
                skillId,
                accepted ? null : 'нет',
                new Date(Date.UTC(2026, 0, 1, 0, 0, createdAtSec)),
            ],
        );
        return id;
    }

    beforeEach(async () => {
        await client.query('DELETE FROM portal_requests');
        await client.query('DELETE FROM stored_file');
        await client.query('DELETE FROM portal_skills');
        await client.query('DELETE FROM portal_agents');
        await client.query('DELETE FROM auth_user_profiles');
        await client.query('DELETE FROM auth_users');
    });

    it('у навыка без заявок возвращает пустой массив', async () => {
        expect(await query.listLinkedToSkill(await addSkill())).toEqual([]);
    });

    it('только принятые заявки этого навыка, новые первыми', async () => {
        const author = await addUser('alice');
        const skill = await addSkill();
        const other = await addSkill();
        const old = await addRequest(author, 'старая', 1, skill);
        const fresh = await addRequest(author, 'новая', 5, skill);
        await addRequest(author, 'отклонённая', 9, null);
        await addRequest(author, 'чужая', 7, other);
        const list = await query.listLinkedToSkill(skill);
        expect(list.map((r) => r.id)).toEqual([fresh, old]);
        expect(list[0].title).toBe('новая');
    });

    it('автор: ФИО по профилю, без профиля равно логину', async () => {
        const skill = await addSkill();
        const withName = await addUser('ivan', ['Иванов', 'Иван', 'Иванович']);
        const noName = await addUser('bob');
        await addRequest(withName, 'a', 2, skill);
        await addRequest(noName, 'b', 1, skill);
        const [first, second] = await query.listLinkedToSkill(skill);
        expect(first.author).toEqual({
            id: withName,
            login: 'ivan',
            fullName: 'Иванов Иван Иванович',
        });
        expect(second.author).toEqual({ id: noName, login: 'bob', fullName: 'bob' });
        expect(first.createdAt).toBeInstanceOf(Date);
    });

    describe('вложения и поля анкеты v2', () => {
        async function addFile(
            ownerId: string,
            name: string,
            kind: 'document' | 'image',
            mediaType: string,
            size: number,
        ): Promise<string> {
            const id = randomUUID();
            await client.query(
                `INSERT INTO stored_file
                   (id, owner_id, original_name, media_type, kind, size_bytes, storage_key,
                    pinned_at, uploaded_at)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, now(), now())`,
                [id, ownerId, name, mediaType, kind, size, `key-${id}`],
            );
            return id;
        }

        async function addV2Request(authorId: string, createdAtSec: number): Promise<string> {
            const id = randomUUID();
            await client.query(
                `INSERT INTO portal_requests
                   (id, author_id, title, current_process, desired_outcome, data_sources,
                    company_benefit, prior_usage_used, prior_usage_details,
                    frequency_count, frequency_period, minutes_per_run, people_count,
                    decision, created_at)
                 VALUES ($1, $2, 'v2', 'процесс', 'результат', 'источники', 'польза',
                         true, 'пробовали', 1, 'day', 5, 1, 'new', $3)`,
                [id, authorId, new Date(Date.UTC(2026, 0, 1, 0, 0, createdAtSec))],
            );
            return id;
        }

        async function attach(requestId: string, fileId: string, position: number): Promise<void> {
            await client.query(
                'INSERT INTO portal_request_attachments (request_id, file_id, position) VALUES ($1, $2, $3)',
                [requestId, fileId, position],
            );
        }

        it('старая заявка: поля v2 и priorUsage равны null, вложения пустые', async () => {
            const author = await addUser('old');
            const id = await addRequest(author, 'старая', 1, null);
            const view = await query.findView(id);
            expect(view).toMatchObject({
                currentProcess: 'd',
                desiredOutcome: null,
                dataSources: null,
                companyBenefit: null,
                priorUsage: null,
                attachments: [],
            });
        });

        it('заявка v2: три вложения по position, kind и status удалённого файла', async () => {
            const author = await addUser('v2');
            const id = await addV2Request(author, 1);
            const doc = await addFile(
                author,
                'a.xlsx',
                'document',
                'application/vnd.ms-excel',
                100,
            );
            const img = await addFile(author, 'b.png', 'image', 'image/png', 200);
            const gone = await addFile(author, 'c.pdf', 'document', 'application/pdf', 300);
            await attach(id, gone, 2);
            await attach(id, doc, 0);
            await attach(id, img, 1);
            await client.query(
                `UPDATE stored_file SET status = 'deleted', deleted_at = now() WHERE id = $1`,
                [gone],
            );

            const view = await query.findView(id);

            expect(view).toMatchObject({
                desiredOutcome: 'результат',
                dataSources: 'источники',
                companyBenefit: 'польза',
                priorUsage: { used: true, details: 'пробовали' },
            });
            expect(view?.attachments).toEqual([
                {
                    fileId: doc,
                    name: 'a.xlsx',
                    mediaType: 'application/vnd.ms-excel',
                    kind: 'document',
                    sizeBytes: 100,
                    status: 'active',
                },
                {
                    fileId: img,
                    name: 'b.png',
                    mediaType: 'image/png',
                    kind: 'image',
                    sizeBytes: 200,
                    status: 'active',
                },
                {
                    fileId: gone,
                    name: 'c.pdf',
                    mediaType: 'application/pdf',
                    kind: 'document',
                    sizeBytes: 300,
                    status: 'deleted',
                },
            ]);
        });

        it('«Мои заявки»: вложения каждой из двух заявок', async () => {
            const author = await addUser('list');
            const first = await addV2Request(author, 1);
            const second = await addV2Request(author, 2);
            const f1 = await addFile(author, 'one.pdf', 'document', 'application/pdf', 10);
            const f2 = await addFile(author, 'two.png', 'image', 'image/png', 20);
            await attach(first, f1, 0);
            await attach(second, f2, 0);

            const page = await query.listByAuthor(author, { limit: 10, page: 0 });

            expect(page.items.map((r) => [r.id, r.attachments.map((a) => a.fileId)])).toEqual([
                [second, [f2]],
                [first, [f1]],
            ]);
        });
    });
});
