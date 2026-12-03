import type { Client } from 'pg';

export const PROGRAMS_TOTAL = 581;
export const COURSES_TOTAL = 20;
/** Программы с «психолог» в названии, направлении или профиле: i % 10 = 0 (58) + i = 7 + i = 3. */
export const PSYCHOLOGY_PROGRAMS = 60;
export const EDITOR_LOGIN = 'ivanov';

export interface FixtureIds {
    readonly orgA: string;
    readonly orgB: string;
    readonly orgUnused: string;
    readonly projectUsed: string;
    readonly projectUnused: string;
    readonly editorId: string;
}

/**
 * Каталог для запросов редактора: 581 программа ПРГ-0001..0581 (уровень БАК у нечётных, МАГ у чётных,
 * организации A/B/без по i % 3), 20 курсов КРС-0001..0020, плюс программа и курс без source_id.
 */
export async function seedCatalog(client: Client): Promise<FixtureIds> {
    const org = async (name: string): Promise<string> =>
        (
            await client.query<{ id: string }>(
                `INSERT INTO organisation (name) VALUES ($1) RETURNING id`,
                [name],
            )
        ).rows[0].id;
    const orgA = await org('Вуз А');
    const orgB = await org('Вуз Б');
    const orgUnused = await org('Вуз без каталога');
    const projectUsed = (
        await client.query<{ id: string }>(
            `INSERT INTO qualification_project (faculty, name, price) VALUES ('Фак', 'Проект 1', 1500.5) RETURNING id`,
        )
    ).rows[0].id;
    const projectUnused = (
        await client.query<{ id: string }>(
            `INSERT INTO qualification_project (faculty, name) VALUES (NULL, 'Проект 2') RETURNING id`,
        )
    ).rows[0].id;
    const editorId = (
        await client.query<{ id: string }>(
            `INSERT INTO auth_users (login, password_hash) VALUES ($1, 'x') RETURNING id`,
            [EDITOR_LOGIN],
        )
    ).rows[0].id;

    await client.query(
        `INSERT INTO programs (source_id, organization_id, program_level_id, specialization, direction, profile, qualification_project_id)
         SELECT 'ПРГ-' || lpad(i::text, 4, '0'),
                CASE i % 3 WHEN 0 THEN $1::uuid WHEN 1 THEN $2::uuid ELSE NULL END,
                (SELECT id FROM program_levels WHERE code = CASE WHEN i % 2 = 1 THEN 'БАК' ELSE 'МАГ' END),
                CASE WHEN i % 10 = 0 THEN 'Практическая Психология ' || i ELSE 'Программа ' || i END,
                CASE WHEN i = 7 THEN 'Психологическое консультирование' ELSE 'Направление ' || i END,
                CASE WHEN i = 3 THEN 'Клиническая психология' ELSE NULL END,
                CASE WHEN i = 1 THEN $3::uuid ELSE NULL END
         FROM generate_series(1, ${String(PROGRAMS_TOTAL)}) AS i`,
        [orgA, orgB, projectUsed],
    );
    // Программа без source_id: в списках не видна, но ссылается на организацию.
    await client.query(
        `INSERT INTO programs (source_id, organization_id, specialization) VALUES (NULL, $1, 'Скрытая психология')`,
        [orgA],
    );
    // Каждая программа: вариант «pko» (основа 11 кл.) с ценой 100000 + i; кратные 5 - ещё «pko_online» с двумя ценами.
    await client.query(
        `INSERT INTO program_offers (program_id, study_format_id, admission_base_id)
         SELECT p.id, (SELECT id FROM study_formats WHERE code = 'pko'),
                (SELECT id FROM admission_bases WHERE code = 'grade11')
         FROM programs p WHERE p.source_id IS NOT NULL`,
    );
    await client.query(
        `INSERT INTO program_offers (program_id, study_format_id)
         SELECT p.id, (SELECT id FROM study_formats WHERE code = 'pko_online')
         FROM programs p WHERE p.source_id IS NOT NULL AND substr(p.source_id, 5)::int % 5 = 0`,
    );
    await client.query(
        `INSERT INTO offer_prices (offer_id, period, kind, amount)
         SELECT o.id, 'first_year', 'standard',
                CASE WHEN o.admission_base_id IS NOT NULL THEN 100000 + substr(p.source_id, 5)::int ELSE 50000.5 END
         FROM program_offers o JOIN programs p ON p.id = o.program_id`,
    );
    await client.query(
        `INSERT INTO offer_prices (offer_id, period, kind, amount)
         SELECT o.id, 'next_years', 'standard', 40000
         FROM program_offers o WHERE o.admission_base_id IS NULL`,
    );
    await client.query(
        `INSERT INTO program_exams (program_id, admission_base_id, kind, text)
         SELECT p.id, (SELECT id FROM admission_bases WHERE code = 'vo'), 'required', 'Русский язык'
         FROM programs p WHERE p.source_id = 'ПРГ-0002'`,
    );

    await client.query(
        `INSERT INTO courses (source_id, organization_id, course_kind_id, name, direction)
         SELECT 'КРС-' || lpad(i::text, 4, '0'),
                CASE WHEN i % 2 = 0 THEN $1::uuid ELSE $2::uuid END,
                (SELECT id FROM course_kinds WHERE code = CASE WHEN i % 2 = 0 THEN 'ПК' ELSE 'ПП' END),
                CASE WHEN i = 4 THEN 'Детская психология' ELSE 'Курс ' || i END,
                'Образование'
         FROM generate_series(1, ${String(COURSES_TOTAL)}) AS i`,
        [orgA, orgB],
    );
    await client.query(`INSERT INTO courses (source_id, name) VALUES (NULL, 'Скрытый курс')`);
    await client.query(
        `INSERT INTO course_offers (course_id, tariff, study_format_id, hours)
         SELECT c.id, 'default', (SELECT id FROM study_formats WHERE code = 'course_online'), 72
         FROM courses c WHERE c.source_id IS NOT NULL`,
    );
    await client.query(
        `INSERT INTO course_prices (course_offer_id, kind, amount)
         SELECT o.id, 'full', 9990 FROM course_offers o`,
    );
    return { orgA, orgB, orgUnused, projectUsed, projectUnused, editorId };
}
