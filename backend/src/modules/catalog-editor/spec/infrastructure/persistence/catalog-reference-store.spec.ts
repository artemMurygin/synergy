import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CatalogEditDuplicateError, CatalogEntityInUseError } from '../../../domain/errors';
import { PriceAmount } from '../../../domain/price-amount';
import type { QualificationProjectFields } from '../../../domain/qualification-project';
import { RecordVersion } from '../../../domain/record-version';
import { CatalogReferenceStore } from '../../../infrastructure/persistence/catalog-reference-store';
import {
    createTestDatabase,
    hasTestDatabase,
    type TestDatabase,
} from '../../support/reference-test-database';
import { PROGRAMS_TOTAL, seedCatalog, type FixtureIds } from './catalog-query.fixtures';

// Интеграционный тест: нужна PostgreSQL (PROGRAMS_ETL_TEST_ADMIN_URL), иначе пропускается.
describe.skipIf(!hasTestDatabase)('CatalogReferenceStore (БД)', () => {
    let db: TestDatabase;
    let ids: FixtureIds;
    let store: CatalogReferenceStore;
    const editor = (): { userId: string } => ({ userId: ids.editorId });

    const rows = async <T extends object>(text: string, params: unknown[] = []): Promise<T[]> =>
        (await db.client.query<T>(text, params)).rows;
    const formatId = async (code: string): Promise<number> =>
        (await rows<{ id: number }>(`SELECT id FROM study_formats WHERE code = $1`, [code]))[0].id;

    beforeAll(async () => {
        db = await createTestDatabase('ce_ref_store');
        ids = await seedCatalog(db.client);
        store = new CatalogReferenceStore(db.pool);
    }, 180_000);

    afterAll(async () => {
        await db.drop();
    });

    describe('организации', () => {
        it('lockOrganisation: число ссылок, версия 1; нет организации - null', async () => {
            const locked = await store.inTransaction((tx) => tx.lockOrganisation(ids.orgA));
            expect(locked).toMatchObject({
                id: ids.orgA,
                name: 'Вуз А',
                programsCount: 194,
                coursesCount: 10,
            });
            expect(locked?.mark.version.value).toBe(1);
            const missing = await store.inTransaction((tx) =>
                tx.lockOrganisation('00000000-0000-4000-8000-000000000000'),
            );
            expect(missing).toBeNull();
        });

        it('lockOrganisation держит FOR UPDATE до конца транзакции', async () => {
            let nowaitCode: string | undefined;
            await store.inTransaction(async (tx) => {
                await tx.lockOrganisation(ids.orgUnused);
                try {
                    await db.client.query(`BEGIN`);
                    await db.client.query(`SET LOCAL lock_timeout = '300ms'`);
                    await db.client.query(`SELECT 1 FROM organisation WHERE id = $1 FOR UPDATE`, [
                        ids.orgUnused,
                    ]);
                } catch (error) {
                    nowaitCode = (error as { code?: string }).code;
                } finally {
                    await db.client.query(`ROLLBACK`);
                }
            });
            expect(nowaitCode).toBe('55P03');
        });

        it('saveOrganisation: вставка и переименование; точный дубль - CatalogEditDuplicateError', async () => {
            const id = await store.inTransaction((tx) =>
                tx.saveOrganisation({ id: null, name: 'Новый вуз' }),
            );
            expect(await rows(`SELECT name FROM organisation WHERE id = $1`, [id])).toEqual([
                { name: 'Новый вуз' },
            ]);
            await store.inTransaction((tx) =>
                tx.saveOrganisation({ id, name: 'Вуз переименован' }),
            );
            expect(
                (
                    await rows<{ name: string }>(`SELECT name FROM organisation WHERE id = $1`, [
                        id,
                    ])
                )[0].name,
            ).toBe('Вуз переименован');
            await expect(
                store.inTransaction((tx) => tx.saveOrganisation({ id: null, name: 'Вуз А' })),
            ).rejects.toBeInstanceOf(CatalogEditDuplicateError);
        });

        it('deleteOrganisation: используемая - CatalogEntityInUseError с числом ссылок, неиспользуемая удаляется', async () => {
            await expect(
                store.inTransaction((tx) => tx.deleteOrganisation(ids.orgB)),
            ).rejects.toMatchObject({ constructor: CatalogEntityInUseError, usageCount: 204 });
            expect(await rows(`SELECT 1 FROM organisation WHERE id = $1`, [ids.orgB])).toHaveLength(
                1,
            );
            const spare = await store.inTransaction((tx) =>
                tx.saveOrganisation({ id: null, name: 'Лишний' }),
            );
            await store.inTransaction((tx) => tx.deleteOrganisation(spare));
            expect(await rows(`SELECT 1 FROM organisation WHERE id = $1`, [spare])).toHaveLength(0);
        });

        it('откат: исключение в работе отменяет запись', async () => {
            await expect(
                store.inTransaction(async (tx) => {
                    await tx.saveOrganisation({ id: null, name: 'Призрак' });
                    throw new Error('сбой');
                }),
            ).rejects.toThrow('сбой');
            expect(await rows(`SELECT 1 FROM organisation WHERE name = 'Призрак'`)).toHaveLength(0);
        });
    });

    describe('проекты «Квалификация»', () => {
        const fields = (
            name: string,
            faculty: string | null = null,
        ): QualificationProjectFields => ({
            faculty,
            name,
            intro: 'речь',
            price: PriceAmount.of(1200.25),
            paymentOptions: null,
            duration: '1 год',
            presentation: null,
            curriculum: null,
            shortDescription: null,
            notes: null,
        });

        it('lockProject: поля, число программ, версия 1', async () => {
            const locked = await store.inTransaction((tx) => tx.lockProject(ids.projectUsed));
            expect(locked).toMatchObject({ id: ids.projectUsed, programsCount: 1 });
            expect(locked?.fields).toMatchObject({ faculty: 'Фак', name: 'Проект 1' });
            expect(locked?.fields.price?.rubles).toBe(1500.5);
            expect(locked?.mark.version.value).toBe(1);
            expect(
                await store.inTransaction((tx) =>
                    tx.lockProject('00000000-0000-4000-8000-000000000000'),
                ),
            ).toBeNull();
        });

        it('saveProject: вставка, обновление и дубль пары факультет + название', async () => {
            const id = await store.inTransaction((tx) =>
                tx.saveProject({ id: null, fields: fields('Проект 3', 'Фак') }),
            );
            const [inserted] = await rows<{ price: string; intro_speech: string }>(
                `SELECT price::text, intro_speech FROM qualification_project WHERE id = $1`,
                [id],
            );
            expect(inserted).toEqual({ price: '1200.25', intro_speech: 'речь' });
            await store.inTransaction((tx) =>
                tx.saveProject({ id, fields: { ...fields('Проект 3', 'Фак'), price: null } }),
            );
            expect(
                (
                    await rows<{ price: string | null }>(
                        `SELECT price FROM qualification_project WHERE id = $1`,
                        [id],
                    )
                )[0].price,
            ).toBeNull();
            await expect(
                store.inTransaction((tx) =>
                    tx.saveProject({ id: null, fields: fields('Проект 1', 'Фак') }),
                ),
            ).rejects.toBeInstanceOf(CatalogEditDuplicateError);
        });

        it('deleteProject: проект с программами не удаляется (связь у программ не обнуляется)', async () => {
            await expect(
                store.inTransaction((tx) => tx.deleteProject(ids.projectUsed)),
            ).rejects.toMatchObject({ constructor: CatalogEntityInUseError, usageCount: 1 });
            expect(
                await rows(`SELECT 1 FROM programs WHERE qualification_project_id = $1`, [
                    ids.projectUsed,
                ]),
            ).toHaveLength(1);
            await store.inTransaction((tx) => tx.deleteProject(ids.projectUnused));
            expect(
                await rows(`SELECT 1 FROM qualification_project WHERE id = $1`, [
                    ids.projectUnused,
                ]),
            ).toHaveLength(0);
        });
    });

    describe('справочники', () => {
        it('lockDictionaryEntry: число ссылок считается по вариантам и испытаниям, а не по записям', async () => {
            await db.client.query(
                `INSERT INTO program_offers (program_id, study_format_id, admission_base_id)
                 SELECT p.id, (SELECT id FROM study_formats WHERE code = 'pko_online'),
                        (SELECT id FROM admission_bases WHERE code = 'grade11')
                 FROM programs p WHERE p.source_id = 'ПРГ-0001'`,
            );
            await db.client.query(
                `INSERT INTO program_exams (program_id, admission_base_id, kind, text)
                 SELECT p.id, (SELECT id FROM admission_bases WHERE code = 'grade11'), 'required', 'Математика'
                 FROM programs p WHERE p.source_id = 'ПРГ-0001'`,
            );
            try {
                const base = await db.client.query<{ id: number }>(
                    `SELECT id FROM admission_bases WHERE code = 'grade11'`,
                );
                const lockedBase = await store.inTransaction((tx) =>
                    tx.lockDictionaryEntry('admission_base', base.rows[0].id),
                );
                expect(lockedBase).toMatchObject({
                    programsCount: PROGRAMS_TOTAL + 2,
                    coursesCount: 0,
                });
                const lockedFormat = await store.inTransaction(async (tx) =>
                    tx.lockDictionaryEntry('study_format', await formatId('pko_online')),
                );
                expect(lockedFormat?.programsCount).toBe(117);
            } finally {
                await db.client.query(`DELETE FROM program_exams WHERE text = 'Математика'`);
                await db.client.query(
                    `DELETE FROM program_offers WHERE admission_base_id IS NOT NULL
                       AND study_format_id = (SELECT id FROM study_formats WHERE code = 'pko_online')`,
                );
            }
        });

        it('lockDictionaryEntry: ссылки программ и курсов, группы формы, версия 1', async () => {
            const id = await formatId('pko');
            const locked = await store.inTransaction((tx) =>
                tx.lockDictionaryEntry('study_format', id),
            );
            expect(locked).toMatchObject({
                dictionary: 'study_format',
                programsCount: PROGRAMS_TOTAL,
                coursesCount: 0,
            });
            expect(locked?.entry).toMatchObject({ id, code: 'pko', groups: ['offline'] });
            expect(locked?.mark.version.value).toBe(1);
            expect(
                await store.inTransaction((tx) => tx.lockDictionaryEntry('study_format', 32000)),
            ).toBeNull();
        });

        it('смена кода формы сохраняет связи вариантов', async () => {
            const id = await formatId('pko');
            await store.inTransaction((tx) =>
                tx.saveDictionaryEntry('study_format', {
                    id,
                    code: 'pko_renamed',
                    name: 'ПКО (новое название)',
                    sortOrder: 1,
                    groups: null,
                }),
            );
            const [linked] = await rows<{ n: string }>(
                `SELECT count(*)::text AS n FROM program_offers o JOIN study_formats f ON f.id = o.study_format_id
                 WHERE f.code = 'pko_renamed'`,
            );
            expect(linked.n).toBe(String(PROGRAMS_TOTAL));
            // groups: null не трогает группы.
            expect(
                await rows(
                    `SELECT group_code FROM study_format_groups WHERE study_format_id = $1`,
                    [id],
                ),
            ).toEqual([{ group_code: 'offline' }]);
            await store.inTransaction((tx) =>
                tx.saveDictionaryEntry('study_format', {
                    id,
                    code: 'pko',
                    name: 'ПКО — программа классического обучения',
                    sortOrder: 1,
                    groups: null,
                }),
            );
        });

        it('удаление используемой формы отклоняется (23503): CatalogEntityInUseError с числом ссылок', async () => {
            const id = await formatId('pko');
            await expect(
                store.inTransaction((tx) => tx.deleteDictionaryEntry('study_format', id)),
            ).rejects.toMatchObject({
                constructor: CatalogEntityInUseError,
                usageCount: PROGRAMS_TOTAL,
            });
            expect(await rows(`SELECT 1 FROM study_formats WHERE id = $1`, [id])).toHaveLength(1);
        });

        it('группы формы заменяются набором целиком; вставка и удаление неиспользуемой формы', async () => {
            const id = await store.inTransaction((tx) =>
                tx.saveDictionaryEntry('study_format', {
                    id: null,
                    code: 'test_format',
                    name: 'Тестовая',
                    sortOrder: 99,
                    groups: ['distance', 'offline'],
                }),
            );
            const groups = async (): Promise<string[]> =>
                (
                    await rows<{ group_code: string }>(
                        `SELECT group_code FROM study_format_groups WHERE study_format_id = $1 ORDER BY group_code`,
                        [id],
                    )
                ).map((r) => r.group_code);
            expect(await groups()).toEqual(['distance', 'offline']);
            await store.inTransaction((tx) =>
                tx.saveDictionaryEntry('study_format', {
                    id,
                    code: 'test_format',
                    name: 'Тестовая',
                    sortOrder: 99,
                    groups: ['part_time'],
                }),
            );
            expect(await groups()).toEqual(['part_time']);
            await store.inTransaction((tx) =>
                tx.saveDictionaryEntry('study_format', {
                    id,
                    code: 'test_format',
                    name: 'Тестовая',
                    sortOrder: 99,
                    groups: [],
                }),
            );
            expect(await groups()).toEqual([]);
            await store.inTransaction((tx) => tx.deleteDictionaryEntry('study_format', id));
            expect(await rows(`SELECT 1 FROM study_formats WHERE id = $1`, [id])).toHaveLength(0);
        });

        it('дубль кода - CatalogEditDuplicateError; порядок и название обновляются', async () => {
            await expect(
                store.inTransaction((tx) =>
                    tx.saveDictionaryEntry('program_level', {
                        id: null,
                        code: 'БАК',
                        name: 'Другой',
                        sortOrder: 50,
                        groups: null,
                    }),
                ),
            ).rejects.toBeInstanceOf(CatalogEditDuplicateError);
            const [{ id }] = await rows<{ id: number }>(
                `SELECT id FROM course_kinds WHERE code = 'пакет'`,
            );
            await store.inTransaction((tx) =>
                tx.saveDictionaryEntry('course_kind', {
                    id,
                    code: 'пакет',
                    name: 'Пакет курсов',
                    sortOrder: 42,
                    groups: null,
                }),
            );
            expect(
                await rows(`SELECT name, sort_order FROM course_kinds WHERE id = $1`, [id]),
            ).toEqual([{ name: 'Пакет курсов', sort_order: 42 }]);
        });
    });

    interface MarkRow {
        version: number;
        is_deleted: boolean;
        updated_by: string | null;
    }

    describe('bumpMark (ключи D5)', () => {
        const at = new Date('2026-06-01T12:00:00Z');
        const mark = async (type: string, key: string): Promise<MarkRow | undefined> =>
            (
                await rows<MarkRow>(
                    `SELECT version, is_deleted, updated_by FROM catalog_editor_marks WHERE entity_type = $1 AND entity_key = $2`,
                    [type, key],
                )
            )[0];

        it('нет отметки и версия 1: вставка с версией 2; повтор со старой версией - false', async () => {
            const key = ids.orgUnused + '-x';
            const ok = await store.inTransaction((tx) =>
                tx.bumpMark('organisation', key, RecordVersion.of(1), editor(), at),
            );
            expect(ok).toBe(true);
            expect(await mark('organisation', key)).toEqual({
                version: 2,
                is_deleted: false,
                updated_by: ids.editorId,
            });
            const stale = await store.inTransaction((tx) =>
                tx.bumpMark('organisation', key, RecordVersion.of(1), editor(), at),
            );
            expect(stale).toBe(false);
            expect((await mark('organisation', key))?.version).toBe(2);
        });

        it('актуальная версия поднимается на 1; isDeleted сохраняется', async () => {
            const key = '777';
            await store.inTransaction((tx) =>
                tx.bumpMark('study_format', key, RecordVersion.of(1), editor(), at),
            );
            const ok = await store.inTransaction((tx) =>
                tx.bumpMark('study_format', key, RecordVersion.of(2), editor(), at, true),
            );
            expect(ok).toBe(true);
            expect(await mark('study_format', key)).toMatchObject({ version: 3, is_deleted: true });
        });

        it('нет отметки, ожидалась версия больше 1: false, строка не создаётся', async () => {
            const ok = await store.inTransaction((tx) =>
                tx.bumpMark('course_kind', '888', RecordVersion.of(4), editor(), at),
            );
            expect(ok).toBe(false);
            expect(await mark('course_kind', '888')).toBeUndefined();
        });

        it('lock* видит поднятую отметку', async () => {
            await store.inTransaction((tx) =>
                tx.bumpMark('organisation', ids.orgA, RecordVersion.of(1), editor(), at),
            );
            const locked = await store.inTransaction((tx) => tx.lockOrganisation(ids.orgA));
            expect(locked?.mark.version.value).toBe(2);
            expect(locked?.mark.updatedBy).toBe(ids.editorId);
        });
    });
});
