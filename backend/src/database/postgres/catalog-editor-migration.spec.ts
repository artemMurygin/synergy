import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrate } from './migrator';

// Интеграционный тест: нужна чистая PostgreSQL с pgvector.
// Админский URL задаётся через PROGRAMS_ETL_TEST_ADMIN_URL. Без него тест пропускается.
const adminUrl = process.env.PROGRAMS_ETL_TEST_ADMIN_URL;

function withDatabase(url: string, database: string): string {
    const parsed = new URL(url);
    parsed.pathname = `/${database}`;
    return parsed.toString();
}

describe.skipIf(adminUrl === undefined)('060_catalog_editor migration', () => {
    const dbName = `ce_mig_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
    let client: Client;

    const query = async (sql: string, params: unknown[] = []): Promise<Record<string, unknown>[]> =>
        (await client.query<Record<string, unknown>>(sql, params)).rows;

    const insertMark = async (
        entityType: string,
        entityKey: string,
        version: number,
        updatedBy: string | null = null,
    ): Promise<void> => {
        await query(
            `INSERT INTO catalog_editor_marks (entity_type, entity_key, version, updated_at, updated_by)
             VALUES ($1, $2, $3, now(), $4)`,
            [entityType, entityKey, version, updatedBy],
        );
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
    }, 60_000);

    afterAll(async () => {
        await client.end();
        const admin = new Client({ connectionString: adminUrl });
        await admin.connect();
        await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
        await admin.end();
    });

    it('grants catalog.edit without scope to the admin role only', async () => {
        const rows = await query(
            `SELECT r.system_key, p.scope FROM auth_role_permissions p
             JOIN auth_roles r ON r.id = p.role_id WHERE p.permission = 'catalog.edit'`,
        );
        expect(rows).toEqual([{ system_key: 'admin', scope: null }]);
    });

    it('stores a mark and defaults is_deleted to false', async () => {
        await insertMark('program', 'ПРГ-0001', 2);
        const rows = await query(
            `SELECT version, is_deleted, updated_by FROM catalog_editor_marks
             WHERE entity_type = 'program' AND entity_key = 'ПРГ-0001'`,
        );
        expect(rows).toEqual([{ version: 2, is_deleted: false, updated_by: null }]);
    });

    it('accepts every allowed entity type', async () => {
        for (const type of [
            'course',
            'organisation',
            'qualification_project',
            'program_level',
            'study_format',
            'admission_base',
            'course_kind',
        ]) {
            await insertMark(type, 'k1', 2);
        }
        const [{ count }] = await query(`SELECT count(*)::int AS count FROM catalog_editor_marks`);
        expect(count).toBe(8);
    });

    it('rejects an unknown entity type', async () => {
        await expect(insertMark('bogus', 'x', 2)).rejects.toThrow(/check/i);
    });

    it('rejects version below 2', async () => {
        await expect(insertMark('program', 'ПРГ-0002', 1)).rejects.toThrow(/check/i);
    });

    it('rejects a duplicate (entity_type, entity_key)', async () => {
        await insertMark('program', 'ПРГ-0003', 2);
        await expect(insertMark('program', 'ПРГ-0003', 3)).rejects.toThrow(/duplicate key/i);
    });

    it('sets updated_by to null when the user is deleted', async () => {
        const userId = randomUUID();
        await query(`INSERT INTO auth_users (id, login, password_hash) VALUES ($1, $2, 'x')`, [
            userId,
            `u_${userId.slice(0, 8)}`,
        ]);
        await insertMark('course', 'КРС-0001', 2, userId);
        await query(`DELETE FROM auth_users WHERE id = $1`, [userId]);
        const rows = await query(
            `SELECT updated_by FROM catalog_editor_marks WHERE entity_key = 'КРС-0001'`,
        );
        expect(rows).toEqual([{ updated_by: null }]);
    });

    it('has no foreign key to catalog tables', async () => {
        const rows = await query(
            `SELECT confrelid::regclass::text AS ref FROM pg_constraint
             WHERE conrelid = 'catalog_editor_marks'::regclass AND contype = 'f'`,
        );
        expect(rows).toEqual([{ ref: 'auth_users' }]);
    });
});
