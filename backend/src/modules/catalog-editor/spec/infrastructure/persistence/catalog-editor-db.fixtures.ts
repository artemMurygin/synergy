import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { createPool, type DatabasePool } from 'slonik';
import { migrate } from '../../../../../database/postgres/migrator';
import {
    CatalogDictionaryReader,
    readCatalogDictionaries,
} from '../../../../price-policy-rag/infrastructure/persistence/catalog-dictionary-reader';
import { CatalogEditorStore } from '../../../infrastructure/persistence/catalog-editor-store';

/** Интеграционные тесты хранилища: нужна PostgreSQL, иначе пропускаются. */
export const adminUrl = process.env.PROGRAMS_ETL_TEST_ADMIN_URL;
export const hasDb = adminUrl !== undefined && adminUrl !== '';

function withDatabase(url: string, database: string): string {
    const parsed = new URL(url);
    parsed.pathname = `/${database}`;
    return parsed.toString();
}

export interface TestDb {
    readonly client: Client;
    readonly pool: DatabasePool;
    readonly store: CatalogEditorStore;
    readonly reader: CatalogDictionaryReader;
    close(): Promise<void>;
}

export async function createTestDb(prefix: string): Promise<TestDb> {
    const dbName = `${prefix}_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
    const admin = new Client({ connectionString: adminUrl });
    await admin.connect();
    await admin.query(`CREATE DATABASE ${dbName}`);
    await admin.end();
    const dbUrl = withDatabase(adminUrl ?? '', dbName);
    await migrate(dbUrl);
    const client = new Client({ connectionString: dbUrl });
    await client.connect();
    const pool = await createPool(dbUrl);
    const reader = new CatalogDictionaryReader(pool, 30_000);
    const store = new CatalogEditorStore(pool, readCatalogDictionaries);
    return {
        client,
        pool,
        reader,
        store,
        async close() {
            await pool.end();
            await client.end();
            const cleanup = new Client({ connectionString: adminUrl });
            await cleanup.connect();
            await cleanup.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
            await cleanup.end();
        },
    };
}

export const CATALOG_TABLES = [
    'search_documents',
    'program_exams',
    'offer_prices',
    'program_offers',
    'programs',
    'program_info',
    'qualification_project',
    'course_prices',
    'course_offers',
    'courses',
    'course_info',
    'organisation',
    'catalog_editor_marks',
];

export interface SeededCatalog {
    readonly orgId: string;
    readonly projectId: string;
    readonly programId: string;
    readonly programInfoId: string;
    readonly programOfferId: string;
    readonly secondProgramOfferId: string;
    readonly firstYearPriceId: string;
    readonly examId: string;
    readonly courseId: string;
    readonly courseInfoId: string;
    readonly courseOfferId: string;
    readonly coursePriceId: string;
    readonly userId: string;
}

/** Программа ПРГ-0001 (2 варианта, цены, испытание, описание) и курс КРС-0001; очищает каталог. */
export async function seedCatalog(client: Client): Promise<SeededCatalog> {
    await client.query(`TRUNCATE ${CATALOG_TABLES.join(', ')}`);
    const one = async (text: string, values: unknown[] = []): Promise<string> =>
        (await client.query<{ id: string }>(text, values)).rows[0].id;

    const orgId = await one(`INSERT INTO organisation (name) VALUES ('Вуз') RETURNING id`);
    const projectId = await one(
        `INSERT INTO qualification_project (name) VALUES ('Проект') RETURNING id`,
    );
    const programInfoId = await one(
        `INSERT INTO program_info (about, teachers) VALUES ('о программе', 'преподаватели') RETURNING id`,
    );
    const programId = await one(
        `INSERT INTO programs (source_id, organization_id, program_level_id, has_government_support,
            specialization, direction, direction_code, qualification_project_id, program_info_id, notes)
         VALUES ('ПРГ-0001', $1, (SELECT id FROM program_levels WHERE code = 'БАК'), true,
            'Клиническая психология', 'Психология', '37.03.01', $2, $3, 'заметка') RETURNING id`,
        [orgId, projectId, programInfoId],
    );
    const programOfferId = await one(
        `INSERT INTO program_offers (program_id, study_format_id, admission_base_id, duration, notes)
         VALUES ($1, (SELECT id FROM study_formats WHERE code = 'pko'),
            (SELECT id FROM admission_bases WHERE code = 'grade11'), '4 года', NULL) RETURNING id`,
        [programId],
    );
    const secondProgramOfferId = await one(
        `INSERT INTO program_offers (program_id, study_format_id, admission_base_id)
         VALUES ($1, (SELECT id FROM study_formats WHERE code = 'pko_online'), NULL) RETURNING id`,
        [programId],
    );
    const firstYearPriceId = await one(
        `INSERT INTO offer_prices (offer_id, period, kind, amount)
         VALUES ($1, 'first_year', 'standard', 82404.50) RETURNING id`,
        [programOfferId],
    );
    await client.query(
        `INSERT INTO offer_prices (offer_id, period, kind, amount)
         VALUES ($1, 'next_years', 'standard', 90000)`,
        [programOfferId],
    );
    const examId = await one(
        `INSERT INTO program_exams (program_id, admission_base_id, kind, text)
         VALUES ($1, (SELECT id FROM admission_bases WHERE code = 'grade11'), 'required', 'Русский язык')
         RETURNING id`,
        [programId],
    );
    const courseInfoId = await one(
        `INSERT INTO course_info (about) VALUES ('о курсе') RETURNING id`,
    );
    const courseId = await one(
        `INSERT INTO courses (source_id, organization_id, course_kind_id, name, direction, course_info_id)
         VALUES ('КРС-0001', $1, (SELECT id FROM course_kinds ORDER BY id LIMIT 1), 'Python', 'IT', $2)
         RETURNING id`,
        [orgId, courseInfoId],
    );
    const courseOfferId = await one(
        `INSERT INTO course_offers (course_id, tariff, study_format_id, duration, hours)
         VALUES ($1, 'default', (SELECT id FROM study_formats WHERE code = 'course_do'), '3 месяца', 72)
         RETURNING id`,
        [courseId],
    );
    const coursePriceId = await one(
        `INSERT INTO course_prices (course_offer_id, kind, amount) VALUES ($1, 'full', 15000.5) RETURNING id`,
        [courseOfferId],
    );
    const userId = await one(
        `INSERT INTO auth_users (login, password_hash) VALUES ($1, 'x') RETURNING id`,
        [`editor-${randomUUID()}`],
    );
    return {
        orgId,
        projectId,
        programId,
        programInfoId,
        programOfferId,
        secondProgramOfferId,
        firstYearPriceId,
        examId,
        courseId,
        courseInfoId,
        courseOfferId,
        coursePriceId,
        userId,
    };
}
