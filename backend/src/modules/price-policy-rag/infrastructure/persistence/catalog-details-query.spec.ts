import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { createPool, type DatabasePool } from 'slonik';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrate } from '../../../../database/postgres/migrator';
import { parseCatalogId } from '../../domain/catalog-id';
import { CatalogDetailsQuery } from './catalog-details-query';

// Интеграционный тест: нужна PostgreSQL с vector и pg_search. Без PROGRAMS_ETL_TEST_ADMIN_URL пропускается.
const adminUrl = process.env.PROGRAMS_ETL_TEST_ADMIN_URL;

function withDatabase(url: string, database: string): string {
    const parsed = new URL(url);
    parsed.pathname = `/${database}`;
    return parsed.toString();
}

describe.skipIf(adminUrl === undefined || adminUrl === '')('CatalogDetailsQuery (БД)', () => {
    const dbName = `details_query_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
    let client: Client;
    let pool: DatabasePool;
    let query: CatalogDetailsQuery;
    let calls = 0;

    const progFull = randomUUID();
    const progEmpty = randomUUID();
    const courseFull = randomUUID();
    const courseEmpty = randomUUID();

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
        // Счётчик запросов: реализация обязана ходить только через pool.any.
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
        query = new CatalogDetailsQuery(counting);

        const org = randomUUID();
        const qp = randomUUID();
        const pi = randomUUID();
        const ci = randomUUID();
        const offer1 = randomUUID();
        const offer2 = randomUUID();
        const cOffer = randomUUID();
        await client.query(
            `INSERT INTO organisation (id, name, notes) VALUES ('${org}', 'Вуз А', 'примечание вуза')`,
        );
        await client.query(
            `INSERT INTO qualification_project (id, faculty, name, intro_speech, price, payment_options, duration,
                brief, notes, curriculum, presentation)
             VALUES ('${qp}', 'Фак Кв', 'Проект Кв', 'вступление', 1000.5, 'помесячно', '3 мес.',
                'краткое описание', 'заметка кв', 'http://qplan', 'http://qpres')`,
        );
        await client.query(
            `INSERT INTO program_info (id, about, careers, extra, goals, teaching_career, academic_degree, freshman_kit)
             VALUES ('${pi}', 'о программе', 'карьера', NULL, 'цели', 'преподавание', 'степень', '  ')`,
        );
        await client.query(
            `INSERT INTO programs (id, source_id, organization_id, program_level_id, has_government_support,
                direction, profile, specialization, notes, faculty, direction_code, qualification_diploma,
                qualification_project_id, program_info_id, curriculum, product_presentation)
             VALUES ('${progFull}', 'ПРГ-0001', '${org}', (SELECT id FROM program_levels WHERE code='БАК'), true,
                'Информатика', 'ИИ', 'Спец', 'примечание программы', 'ФИТ', '09.03.01', 'Бакалавр', '${qp}', '${pi}', 'http://plan', 'http://pres')`,
        );
        await client.query(
            `INSERT INTO programs (id, source_id, direction) VALUES ('${progEmpty}', 'ПРГ-0002', 'Пустая')`,
        );
        await client.query(
            `INSERT INTO program_offers (id, program_id, study_format_id, admission_base_id, duration, notes) VALUES
             ('${offer1}', '${progFull}', (SELECT id FROM study_formats WHERE code='pko'),
                (SELECT id FROM admission_bases WHERE code='grade11'), '4 года', 'заметка'),
             ('${offer2}', '${progFull}', (SELECT id FROM study_formats WHERE code='distance'), NULL, NULL, NULL)`,
        );
        await client.query(
            `INSERT INTO offer_prices (offer_id, period, kind, amount) VALUES
             ('${offer1}', 'first_year', 'standard', 100000),
             ('${offer1}', 'first_year', 'job_guarantee', 120000),
             ('${offer1}', 'next_years', 'standard', 90000),
             ('${offer2}', 'first_year', 'standard', 50000)`,
        );
        await client.query(
            `INSERT INTO program_exams (program_id, admission_base_id, kind, text) VALUES
             ('${progFull}', (SELECT id FROM admission_bases WHERE code='grade11'), 'required', 'Математика
Русский'),
             ('${progFull}', NULL, 'audition', 'Прослушивание')`,
        );
        await client.query(
            `INSERT INTO course_info (id, about, faq) VALUES ('${ci}', 'о курсе', 'вопросы')`,
        );
        await client.query(
            `INSERT INTO courses (id, source_id, organization_id, course_kind_id, name, direction, document,
                course_info_id, curriculum, notes)
             VALUES ('${courseFull}', 'КРС-0001', '${org}', (SELECT id FROM course_kinds WHERE code='ПК'),
                'Python', 'ИТ', 'Удостоверение', '${ci}', 'http://cplan', 'примечание курса')`,
        );
        await client.query(
            `INSERT INTO courses (id, source_id, name) VALUES ('${courseEmpty}', 'КРС-0002', 'Пустой')`,
        );
        await client.query(
            `INSERT INTO course_offers (id, course_id, tariff, study_format_id, duration, hours, notes)
             VALUES ('${cOffer}', '${courseFull}', 'basic', (SELECT id FROM study_formats WHERE code='course_online'),
                '2 мес.', 72, 'зам')`,
        );
        await client.query(
            `INSERT INTO course_prices (course_offer_id, kind, amount) VALUES
             ('${cOffer}', 'full', 10000), ('${cOffer}', 'installment', 1000), ('${cOffer}', 'lump_sum', 9000)`,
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

    describe('resolveIds', () => {
        it('возвращает source_id -> внутренний id, ненайденные пропускает', async () => {
            const result = await query.resolveIds('program', [
                parseCatalogId('ПРГ-0001'),
                parseCatalogId('ПРГ-9999'),
            ]);
            expect(result).toEqual(new Map([['ПРГ-0001', progFull]]));
        });

        it('ищет курсы в таблице курсов', async () => {
            const result = await query.resolveIds('course', [parseCatalogId('КРС-0001')]);
            expect(result.get('КРС-0001')).toBe(courseFull);
        });

        it('id другой сущности не находится', async () => {
            const result = await query.resolveIds('course', [parseCatalogId('ПРГ-0001')]);
            expect(result.size).toBe(0);
        });
    });

    describe('loadSections', () => {
        it('overview программы', async () => {
            const result = await query.loadSections('program', [progFull, progEmpty], ['overview']);
            expect(result.get(progFull)?.overview).toEqual({
                source_id: 'ПРГ-0001',
                title: 'Информатика ИИ',
                direction: 'Информатика',
                profile: 'ИИ',
                specialization: 'Спец',
                level: 'Бакалавриат',
                organisation: 'Вуз А',
                notes: 'примечание программы',
                organisation_notes: 'примечание вуза',
                faculty: 'ФИТ',
                direction_code: '09.03.01',
                government_support: true,
                qualification_diploma: 'Бакалавр',
            });
            expect(result.get(progEmpty)?.overview).toMatchObject({
                source_id: 'ПРГ-0002',
                title: 'Пустая',
                level: null,
                government_support: false,
            });
        });

        it('overview курса', async () => {
            const result = await query.loadSections('course', [courseFull], ['overview']);
            expect(result.get(courseFull)?.overview).toEqual({
                source_id: 'КРС-0001',
                name: 'Python',
                kind: 'Повышение квалификации',
                organisation: 'Вуз А',
                direction: 'ИТ',
                document: 'Удостоверение',
                notes: 'примечание курса',
                organisation_notes: 'примечание вуза',
            });
        });

        it('prices программы: варианты с ценами по периодам и видам', async () => {
            const result = await query.loadSections('program', [progFull, progEmpty], ['prices']);
            const prices = result.get(progFull)?.prices as unknown[];
            expect(prices).toHaveLength(2);
            expect(prices).toContainEqual({
                study_format: 'ПКО — программа классического обучения',
                admission_base: '11 кл.',
                duration: '4 года',
                notes: 'заметка',
                prices: {
                    first_year: { standard: 100000, job_guarantee: 120000 },
                    next_years: { standard: 90000 },
                },
            });
            expect(prices).toContainEqual({
                study_format: 'Очно-заочная (дистанционная) — ДО',
                admission_base: null,
                duration: null,
                notes: null,
                prices: { first_year: { standard: 50000 } },
            });
            expect(result.get(progEmpty)?.prices).toBeUndefined();
        });

        it('prices курса: тариф, форма, срок, часы, цены по видам', async () => {
            const result = await query.loadSections('course', [courseFull], ['prices']);
            expect(result.get(courseFull)?.prices).toEqual([
                {
                    tariff: 'basic',
                    study_format: 'Онлайн',
                    duration: '2 мес.',
                    hours: 72,
                    notes: 'зам',
                    prices: { full: 10000, installment: 1000, lump_sum: 9000 },
                },
            ]);
        });

        it('exams: база, вид, текст как в источнике; нет строк - раздела нет', async () => {
            const result = await query.loadSections('program', [progFull, progEmpty], ['exams']);
            const exams = result.get(progFull)?.exams as unknown[];
            expect(exams).toHaveLength(2);
            expect(exams).toContainEqual({
                admission_base: '11 кл.',
                kind: 'required',
                text: 'Математика\nРусский',
            });
            expect(exams).toContainEqual({
                admission_base: null,
                kind: 'audition',
                text: 'Прослушивание',
            });
            expect(result.get(progEmpty)?.exams).toBeUndefined();
        });

        it('texts программы: только непустые поля', async () => {
            const result = await query.loadSections('program', [progFull, progEmpty], ['texts']);
            const sections = result.get(progFull);
            expect(sections).toMatchObject({ about: 'о программе', careers: 'карьера' });
            expect(sections).toMatchObject({
                goals: 'цели',
                teaching_career: 'преподавание',
                academic_degree: 'степень',
            });
            expect(sections).not.toHaveProperty('freshman_kit');
            expect(sections).not.toHaveProperty('extra');
            expect(sections).not.toHaveProperty('disciplines');
            expect(result.get(progEmpty) ?? {}).not.toHaveProperty('about');
        });

        it('texts курса', async () => {
            const result = await query.loadSections('course', [courseFull], ['texts']);
            expect(result.get(courseFull)).toMatchObject({ about: 'о курсе', faq: 'вопросы' });
        });

        it('qualification', async () => {
            const result = await query.loadSections(
                'program',
                [progFull, progEmpty],
                ['qualification'],
            );
            expect(result.get(progFull)?.qualification).toEqual({
                faculty: 'Фак Кв',
                name: 'Проект Кв',
                intro_speech: 'вступление',
                notes: 'заметка кв',
                curriculum: 'http://qplan',
                presentation: 'http://qpres',
                price: 1000.5,
                payment_options: 'помесячно',
                duration: '3 мес.',
                brief: 'краткое описание',
            });
            expect(result.get(progEmpty)?.qualification).toBeUndefined();
        });

        it('documents: учебный план и презентация', async () => {
            const result = await query.loadSections(
                'program',
                [progFull, progEmpty],
                ['documents'],
            );
            expect(result.get(progFull)?.documents).toEqual({
                curriculum: 'http://plan',
                presentation: 'http://pres',
            });
            expect(result.get(progEmpty)?.documents).toBeUndefined();
            const course = await query.loadSections('course', [courseFull], ['documents']);
            expect(course.get(courseFull)?.documents).toEqual({ curriculum: 'http://cplan' });
        });

        it('один запрос на группу для всех ids, без N+1', async () => {
            calls = 0;
            await query.loadSections(
                'program',
                [progFull, progEmpty],
                ['overview', 'prices', 'exams', 'texts', 'qualification', 'documents'],
            );
            expect(calls).toBeLessThanOrEqual(6);
            calls = 0;
            await query.loadSections('program', [progFull, progEmpty], ['prices']);
            expect(calls).toBe(1);
        });

        it('пустой список ids - пустой результат без запросов', async () => {
            calls = 0;
            const result = await query.loadSections('program', [], ['overview']);
            expect(result.size).toBe(0);
            expect(calls).toBe(0);
        });
    });
});
