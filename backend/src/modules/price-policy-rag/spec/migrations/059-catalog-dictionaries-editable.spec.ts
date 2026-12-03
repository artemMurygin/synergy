import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrate } from '../../../../database/postgres/migrator';
import {
    ADMISSION_BASE_SEED_NAMES,
    COURSE_KIND_SEED_NAMES,
    PROGRAM_LEVEL_SEED_NAMES,
    STUDY_FORMAT_SEED_NAMES,
} from '../../domain/catalog-dictionary-seed';

// Интеграционный тест: нужна PostgreSQL (PROGRAMS_ETL_TEST_ADMIN_URL), иначе пропускается.
const adminUrl = process.env.PROGRAMS_ETL_TEST_ADMIN_URL;

function withDatabase(url: string, database: string): string {
    const parsed = new URL(url);
    parsed.pathname = `/${database}`;
    return parsed.toString();
}

describe.skipIf(adminUrl === undefined)('059_catalog_dictionaries_editable migration', () => {
    const dbName = `catalog_dict_059_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
    let dbUrl: string;
    let client: Client;

    const groupsOf = async (code: string): Promise<string[]> =>
        (
            await client.query<{ group_code: string }>(
                `SELECT g.group_code FROM study_format_groups g
                 JOIN study_formats f ON f.id = g.study_format_id WHERE f.code = $1`,
                [code],
            )
        ).rows
            .map((r) => r.group_code)
            .sort();

    beforeAll(async () => {
        const admin = new Client({ connectionString: adminUrl });
        await admin.connect();
        await admin.query(`CREATE DATABASE ${dbName}`);
        await admin.end();
        dbUrl = withDatabase(adminUrl ?? '', dbName);
        await migrate(dbUrl);
        client = new Client({ connectionString: dbUrl });
        await client.connect();
    }, 120_000);

    afterAll(async () => {
        await client.end();
        const admin = new Client({ connectionString: adminUrl });
        await admin.connect();
        await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
        await admin.end();
    });

    it('distance входит в distance', async () => {
        expect(await groupsOf('distance')).toEqual(['distance']);
    });

    it('pvo_full входит в offline и evening_weekend', async () => {
        expect(await groupsOf('pvo_full')).toEqual(['evening_weekend', 'offline']);
    });

    it('tf без групп', async () => {
        expect(await groupsOf('tf')).toEqual([]);
    });

    it('группа вне четырёх отвергается CHECK', async () => {
        await expect(
            client.query(
                `INSERT INTO study_format_groups (study_format_id, group_code)
                 SELECT id, 'unknown' FROM study_formats WHERE code = 'tf'`,
            ),
        ).rejects.toMatchObject({ code: '23514' });
    });

    it('удаление формы каскадно удаляет группы', async () => {
        await client.query(`INSERT INTO study_formats (code, name) VALUES ('tmp_fmt', 'tmp')`);
        await client.query(
            `INSERT INTO study_format_groups (study_format_id, group_code)
             SELECT id, 'offline' FROM study_formats WHERE code = 'tmp_fmt'`,
        );
        await client.query(`DELETE FROM study_formats WHERE code = 'tmp_fmt'`);
        const { rows } = await client.query(
            `SELECT 1 FROM study_format_groups g
             LEFT JOIN study_formats f ON f.id = g.study_format_id WHERE f.id IS NULL`,
        );
        expect(rows).toHaveLength(0);
    });

    it.each([
        ['program_levels', PROGRAM_LEVEL_SEED_NAMES],
        ['admission_bases', ADMISSION_BASE_SEED_NAMES],
        ['study_formats', STUDY_FORMAT_SEED_NAMES],
        ['course_kinds', COURSE_KIND_SEED_NAMES],
    ])('%s: порядок и названия совпадают с константами', async (table, names) => {
        const { rows } = await client.query<{ code: string; name: string }>(
            `SELECT code, name FROM ${table} ORDER BY sort_order, id`,
        );
        expect(rows.map((r) => r.code)).toEqual(Object.keys(names));
        expect(Object.fromEntries(rows.map((r) => [r.code, r.name]))).toEqual(names);
    });

    it('повторный запуск мигратора ничего не меняет', async () => {
        const before = await client.query(
            `SELECT code, name, sort_order FROM study_formats ORDER BY id`,
        );
        const groupsBefore = await client.query(
            `SELECT * FROM study_format_groups ORDER BY study_format_id, group_code`,
        );
        const applied = await client.query(`SELECT count(*)::int AS n FROM schema_migrations`);
        await migrate(dbUrl);
        expect(
            (await client.query(`SELECT code, name, sort_order FROM study_formats ORDER BY id`))
                .rows,
        ).toEqual(before.rows);
        expect(
            (
                await client.query(
                    `SELECT * FROM study_format_groups ORDER BY study_format_id, group_code`,
                )
            ).rows,
        ).toEqual(groupsBefore.rows);
        expect(
            (await client.query(`SELECT count(*)::int AS n FROM schema_migrations`)).rows,
        ).toEqual(applied.rows);
    });
});
