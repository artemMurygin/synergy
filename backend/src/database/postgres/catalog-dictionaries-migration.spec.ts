import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrate } from './migrator';

// Интеграционный тест: нужна PostgreSQL с установленными vector и pg_search. Админский URL задаётся через
// PROGRAMS_ETL_TEST_ADMIN_URL. Без него тест пропускается.
const adminUrl = process.env.PROGRAMS_ETL_TEST_ADMIN_URL;

function withDatabase(url: string, database: string): string {
    const parsed = new URL(url);
    parsed.pathname = `/${database}`;
    return parsed.toString();
}

const PROGRAM_FORMATS = [
    'pko',
    'pko_online',
    'pvo_full',
    'pvo_mixed',
    'pvd_full',
    'pvd_mixed',
    'distance',
    'distance_tutor',
    'hybrid',
    'tf',
    'pvdr',
    'pzo',
];
const COURSE_FORMATS = [
    'course_do',
    'course_do_self',
    'course_online',
    'course_online_recorded',
    'course_online_live',
    'course_online_3_modules',
    'course_offline',
    'course_correspondence',
    'course_non_academic_online',
    'course_family_attached',
    'course_family_unattached',
    'course_self_education',
];

describe.skipIf(adminUrl === undefined)('048_catalog_dictionaries migration', () => {
    const dbName = `catalog_dict_mig_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
    let dbUrl: string;
    let client: Client;

    const codes = async (table: string): Promise<string[]> =>
        (await client.query<{ code: string }>(`SELECT code FROM ${table}`)).rows
            .map((r) => r.code)
            .sort();
    const sorted = (list: string[]): string[] => [...list].sort();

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

    it.each(['program_levels', 'study_formats', 'admission_bases', 'course_kinds'])(
        'rejects duplicate code in %s with 23505',
        async (table) => {
            const [{ code }] = (
                await client.query<{ code: string }>(`SELECT code FROM ${table} LIMIT 1`)
            ).rows;
            await expect(
                client.query(`INSERT INTO ${table} (code, name) VALUES ($1, 'дубль')`, [code]),
            ).rejects.toMatchObject({ code: '23505' });
        },
    );

    it('rejects duplicate pko in study_formats with 23505', async () => {
        await expect(
            client.query(`INSERT INTO study_formats (code, name) VALUES ('pko', 'дубль')`),
        ).rejects.toMatchObject({ code: '23505' });
    });

    it('has SMALLINT identity id and NOT NULL code, name and sort_order (059)', async () => {
        const { rows } = await client.query<{
            table_name: string;
            column_name: string;
            data_type: string;
            is_nullable: string;
        }>(
            `SELECT table_name, column_name, data_type, is_nullable FROM information_schema.columns
             WHERE table_name IN ('program_levels','study_formats','admission_bases','course_kinds')`,
        );
        expect(rows).toHaveLength(16);
        for (const r of rows) {
            expect(r.is_nullable).toBe('NO');
            if (r.column_name === 'id') expect(r.data_type).toBe('smallint');
        }
    });

    it('seeds program_levels', async () => {
        expect(await codes('program_levels')).toEqual(
            sorted(['АСП', 'БАК', 'МАГ', 'СПО', 'СПЦ', 'ОРД']),
        );
    });

    it('seeds admission_bases', async () => {
        expect(await codes('admission_bases')).toEqual(sorted(['grade9', 'grade11', 'spo', 'vo']));
    });

    it('seeds study_formats: 12 program and 12 course codes', async () => {
        const actual = await codes('study_formats');
        expect(actual).toHaveLength(24);
        expect(actual).toEqual(sorted([...PROGRAM_FORMATS, ...COURSE_FORMATS]));
    });

    it('seeds course_kinds', async () => {
        expect(await codes('course_kinds')).toEqual(
            sorted([
                'ПП',
                'ПК',
                'ДПО',
                'MBA',
                'ПО',
                'ДО',
                'лагерь',
                'курс',
                'пакет',
                'мастер-класс',
            ]),
        );
    });

    it('seeds names', async () => {
        const pko = await client.query<{ name: string }>(
            `SELECT name FROM study_formats WHERE code = 'pko'`,
        );
        expect(pko.rows[0].name).toBe('ПКО — программа классического обучения');
        const g9 = await client.query<{ name: string }>(
            `SELECT name FROM admission_bases WHERE code = 'grade9'`,
        );
        expect(g9.rows[0].name).toBe('9 кл.');
    });
});
