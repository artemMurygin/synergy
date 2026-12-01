import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { createPool, type DatabasePool } from 'slonik';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrate } from '../../../../database/postgres/migrator';
import { parseCatalogId } from '../../domain/catalog-id';
import { CatalogOffersQuery } from './catalog-offers-query';

// Интеграционный тест: нужна PostgreSQL с vector и pg_search. Без PROGRAMS_ETL_TEST_ADMIN_URL пропускается.
const adminUrl = process.env.PROGRAMS_ETL_TEST_ADMIN_URL;

function withDatabase(url: string, database: string): string {
    const parsed = new URL(url);
    parsed.pathname = `/${database}`;
    return parsed.toString();
}

describe.skipIf(adminUrl === undefined || adminUrl === '')('CatalogOffersQuery (БД)', () => {
    const dbName = `offers_query_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
    let client: Client;
    let pool: DatabasePool;
    let query: CatalogOffersQuery;
    let calls = 0;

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
        const counting = new Proxy(pool, {
            get(target, prop, receiver) {
                const value = Reflect.get(target, prop, receiver) as unknown;
                if (prop === 'any' && typeof value === 'function') {
                    return (...args: unknown[]) => {
                        calls += 1;
                        return (value as (...a: unknown[]) => unknown).apply(target, args);
                    };
                }
                return typeof value === 'function'
                    ? (value as (...a: unknown[]) => unknown).bind(target)
                    : value;
            },
        });
        query = new CatalogOffersQuery(counting);

        const qp = randomUUID();
        const p1 = randomUUID();
        const p2 = randomUUID();
        const o1 = randomUUID();
        const o2 = randomUUID();
        const c1 = randomUUID();
        const c2 = randomUUID();
        const co1 = randomUUID();
        const co2 = randomUUID();
        await client.query(
            `INSERT INTO qualification_project (id, name, curriculum, presentation)
             VALUES ('${qp}', 'Проект', 'https://q.example/plan', 'https://q.example/pres')`,
        );
        await client.query(
            `INSERT INTO programs (id, source_id, direction, profile, qualification_project_id, curriculum,
                product_presentation)
             VALUES ('${p1}', 'ПРГ-0160', 'Менеджмент', 'Маркетинг', '${qp}', 'https://p.example/plan',
                'https://p.example/pres')`,
        );
        await client.query(
            `INSERT INTO programs (id, source_id, direction) VALUES ('${p2}', 'ПРГ-0161', 'Пустая')`,
        );
        await client.query(
            `INSERT INTO program_offers (id, program_id, study_format_id, admission_base_id, duration, notes) VALUES
             ('${o1}', '${p1}', (SELECT id FROM study_formats WHERE code='pko'),
                (SELECT id FROM admission_bases WHERE code='grade11'), '4 г', 'заметка'),
             ('${o2}', '${p1}', (SELECT id FROM study_formats WHERE code='distance'), NULL, NULL, NULL)`,
        );
        await client.query(
            `INSERT INTO offer_prices (offer_id, period, kind, amount) VALUES
             ('${o1}', 'first_year', 'standard', 460000),
             ('${o1}', 'next_years', 'standard', 425000),
             ('${o1}', 'first_year', 'job_guarantee', 500000),
             ('${o2}', 'first_year', 'standard', 180000)`,
        );
        await client.query(
            `INSERT INTO courses (id, source_id, name, curriculum) VALUES
             ('${c1}', 'КРС-0001', 'Python', 'https://c.example/plan'),
             ('${c2}', 'КРС-0002', 'Пустой', NULL)`,
        );
        await client.query(
            `INSERT INTO course_offers (id, course_id, tariff, study_format_id, duration, hours, notes) VALUES
             ('${co1}', '${c1}', 'basic', (SELECT id FROM study_formats WHERE code='course_online'), '2 мес.', 72, 'зам'),
             ('${co2}', '${c1}', 'default', NULL, NULL, NULL, NULL)`,
        );
        await client.query(
            `INSERT INTO course_prices (course_offer_id, kind, amount) VALUES
             ('${co1}', 'full', 10000), ('${co1}', 'installment', 1000), ('${co1}', 'lump_sum', 9000),
             ('${co2}', 'lump_sum', 7000)`,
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

    it('программа: варианты, обычная цена и гарантия, документы программы и «Квалификации»', async () => {
        calls = 0;
        const result = await query.load(parseCatalogId('ПРГ-0160'));
        expect(calls).toBe(2);
        expect(result).not.toBeNull();
        expect(result?.sourceId).toBe('ПРГ-0160');
        expect(result?.kind).toBe('program');
        expect(result?.title).toBe('Менеджмент — Маркетинг');
        expect(result?.documents).toEqual({
            curriculum: 'https://p.example/plan',
            productPresentation: 'https://p.example/pres',
            qualificationCurriculum: 'https://q.example/plan',
            qualificationPresentation: 'https://q.example/pres',
        });
        expect(result?.offers).toHaveLength(2);
        const pko = result?.offers.find((o) => o.duration === '4 г');
        expect(pko).toMatchObject({
            kind: 'program',
            admissionBase: '11 кл.',
            tariff: null,
            hours: null,
            notes: 'заметка',
            prices: [
                { kind: 'standard', firstYear: 460000, nextYears: 425000 },
                { kind: 'guarantee', firstYear: 500000, nextYears: null },
            ],
        });
        const distance = result?.offers.find((o) => o.duration === null);
        expect(distance).toMatchObject({
            admissionBase: null,
            prices: [{ kind: 'standard', firstYear: 180000, nextYears: null }],
        });
    });

    it('курс: три вида оплаты, тариф default -> null, документ курса', async () => {
        const result = await query.load(parseCatalogId('КРС-0001'));
        expect(result?.kind).toBe('course');
        expect(result?.title).toBe('Python');
        expect(result?.documents).toEqual({ curriculum: 'https://c.example/plan' });
        const basic = result?.offers.find((o) => o.kind === 'course' && o.tariff === 'basic');
        expect(basic).toMatchObject({
            hours: 72,
            duration: '2 мес.',
            notes: 'зам',
            prices: [
                { kind: 'full', amount: 10000 },
                { kind: 'installment', amount: 1000 },
                { kind: 'lump_sum', amount: 9000 },
            ],
        });
        const dflt = result?.offers.find((o) => o.kind === 'course' && o.tariff === null);
        expect(dflt).toMatchObject({
            studyFormat: null,
            prices: [{ kind: 'lump_sum', amount: 7000 }],
        });
    });

    it('запись без вариантов -> пустой список', async () => {
        const result = await query.load(parseCatalogId('ПРГ-0161'));
        expect(result?.offers).toEqual([]);
        expect(result?.documents).toEqual({});
        const course = await query.load(parseCatalogId('КРС-0002'));
        expect(course?.offers).toEqual([]);
    });

    it('нет записи -> null без запроса цен', async () => {
        calls = 0;
        expect(await query.load(parseCatalogId('ПРГ-9999'))).toBeNull();
        expect(await query.load(parseCatalogId('КРС-9999'))).toBeNull();
        expect(calls).toBe(2);
    });
});
