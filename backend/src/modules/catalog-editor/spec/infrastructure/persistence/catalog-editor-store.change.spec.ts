import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { CatalogRecord } from '../../../domain/catalog-record';
import { applyCatalogEdit, type CatalogEditCommand } from '../../../domain/catalog-edit';
import { CatalogEditDuplicateError } from '../../../domain/errors';
import { RecordVersion } from '../../../domain/record-version';
import {
    createTestDb,
    hasDb,
    seedCatalog,
    type SeededCatalog,
    type TestDb,
} from './catalog-editor-db.fixtures';

describe.skipIf(!hasDb)('CatalogEditorStore: applyChange и bumpMark', () => {
    let db: TestDb;
    let seed: SeededCatalog;

    beforeAll(async () => {
        db = await createTestDb('ce_store_change');
    }, 120_000);
    afterAll(async () => {
        await db.close();
    });
    beforeEach(async () => {
        seed = await seedCatalog(db.client);
    });

    /** Грузит запись, применяет команду доменом и пишет изменения; возвращает запись после. */
    const edit = async (sourceId: string, command: CatalogEditCommand): Promise<void> => {
        await db.store.inTransaction(async (tx) => {
            const record = await tx.loadRecordForUpdate(sourceId);
            if (record === null) throw new Error('нет записи');
            const change = applyCatalogEdit(record, command, await tx.readDictionaries());
            await tx.applyChange(record, change);
        });
    };
    const load = (sourceId: string): Promise<CatalogRecord | null> =>
        db.store.inTransaction((tx) => tx.loadRecordForUpdate(sourceId));

    it('изменение цены', async () => {
        await edit('ПРГ-0001', {
            type: 'update-price',
            expectedVersion: 1,
            offerId: seed.programOfferId,
            priceId: seed.firstYearPriceId,
            patch: { amount: 100000.25 },
        });
        const row = await db.client.query<{ amount: string }>(
            `SELECT amount::text FROM offer_prices WHERE id = $1`,
            [seed.firstYearPriceId],
        );
        expect(row.rows[0].amount).toBe('100000.25');
    });

    it('добавление цены, варианта и испытания программы', async () => {
        await edit('ПРГ-0001', {
            type: 'add-offer',
            expectedVersion: 1,
            offer: { studyFormat: 'pvo_full', admissionBase: 'spo', duration: '3 года' },
        });
        const withOffer = await load('ПРГ-0001');
        const added = withOffer?.offers.find((o) => o.studyFormatCode === 'pvo_full');
        expect(added).toMatchObject({ admissionBaseCode: 'spo', duration: '3 года' });
        await edit('ПРГ-0001', {
            type: 'add-price',
            expectedVersion: 1,
            offerId: added?.id ?? '',
            price: { period: 'first_year', kind: 'job_guarantee', amount: 50000 },
        });
        await edit('ПРГ-0001', {
            type: 'add-exam',
            expectedVersion: 1,
            exam: { admissionBase: 'spo', kind: 'audition', text: 'Собеседование' },
        });
        const after = await load('ПРГ-0001');
        expect(after?.offers.find((o) => o.id === added?.id)?.prices[0].amount.rubles).toBe(50000);
        expect(after?.exams.map((e) => e.text)).toContain('Собеседование');
    });

    it('обновление и удаление испытания', async () => {
        await edit('ПРГ-0001', {
            type: 'update-exam',
            expectedVersion: 1,
            examId: seed.examId,
            patch: { text: 'Математика' },
        });
        expect((await load('ПРГ-0001'))?.exams[0].text).toBe('Математика');
        await edit('ПРГ-0001', { type: 'remove-exam', expectedVersion: 1, examId: seed.examId });
        expect((await load('ПРГ-0001'))?.exams).toEqual([]);
    });

    it('удаление варианта каскадом удаляет его цены', async () => {
        await edit('ПРГ-0001', {
            type: 'remove-offer',
            expectedVersion: 1,
            offerId: seed.programOfferId,
        });
        const prices = await db.client.query<{ n: number }>(
            `SELECT count(*)::int AS n FROM offer_prices`,
        );
        expect(prices.rows[0].n).toBe(0);
        expect((await load('ПРГ-0001'))?.offers.map((o) => o.id)).toEqual([
            seed.secondProgramOfferId,
        ]);
    });

    it('обновление варианта курса и удаление цены курса', async () => {
        await edit('КРС-0001', {
            type: 'update-offer',
            expectedVersion: 1,
            offerId: seed.courseOfferId,
            patch: { hours: 100, tariff: 'premium' },
        });
        await edit('КРС-0001', {
            type: 'remove-price',
            expectedVersion: 1,
            offerId: seed.courseOfferId,
            priceId: seed.coursePriceId,
        });
        const course = await load('КРС-0001');
        expect(course?.offers[0]).toMatchObject({ hours: 100, tariff: 'premium', prices: [] });
    });

    it('обновление полей программы и курса', async () => {
        await edit('ПРГ-0001', {
            type: 'update-record',
            expectedVersion: 1,
            fields: { profile: 'Консультирование', level: 'МАГ', governmentSupport: false },
        });
        const program = await load('ПРГ-0001');
        expect(program?.fields).toMatchObject({
            profile: 'Консультирование',
            level: 'МАГ',
            governmentSupport: false,
        });
        await edit('КРС-0001', {
            type: 'update-record',
            expectedVersion: 1,
            fields: { name: 'Python PRO', direction: null },
        });
        expect((await load('КРС-0001'))?.fields).toMatchObject({
            name: 'Python PRO',
            direction: null,
        });
    });

    it('обновление существующего описания', async () => {
        await edit('ПРГ-0001', {
            type: 'update-record',
            expectedVersion: 1,
            info: { about: 'новое описание', teachers: null },
        });
        const info = (await load('ПРГ-0001'))?.info;
        expect(info?.id).toBe(seed.programInfoId);
        expect(info?.sections.about).toBe('новое описание');
        expect(info?.sections.teachers).toBeNull();
    });

    it('первое описание создаёт program_info и связывает с программой', async () => {
        await db.client.query(`UPDATE programs SET program_info_id = NULL WHERE id = $1`, [
            seed.programId,
        ]);
        await db.client.query(`DELETE FROM program_info`);
        await edit('ПРГ-0001', {
            type: 'update-record',
            expectedVersion: 1,
            info: { about: 'первое описание', studyProcess: 'процесс' },
        });
        const record = await load('ПРГ-0001');
        expect(record?.info?.sections.about).toBe('первое описание');
        expect(record?.info?.sections.studyProcess).toBe('процесс');
        const link = await db.client.query<{ program_info_id: string }>(
            `SELECT program_info_id FROM programs WHERE id = $1`,
            [seed.programId],
        );
        expect(link.rows[0].program_info_id).toBe(record?.info?.id);
    });

    it('первое описание курса создаёт course_info', async () => {
        await db.client.query(`UPDATE courses SET course_info_id = NULL`);
        await db.client.query(`DELETE FROM course_info`);
        await edit('КРС-0001', {
            type: 'update-record',
            expectedVersion: 1,
            info: { faq: 'вопросы', admissionDocuments: 'паспорт' },
        });
        const info = (await load('КРС-0001'))?.info;
        expect(info?.sections).toMatchObject({ faq: 'вопросы', admissionDocuments: 'паспорт' });
    });

    it('дубль варианта: 23505 превращается в CatalogEditDuplicateError', async () => {
        await expect(
            edit('ПРГ-0001', {
                type: 'add-offer',
                expectedVersion: 1,
                offer: { studyFormat: 'pko', admissionBase: 'grade11' },
            }),
        ).rejects.toBeInstanceOf(CatalogEditDuplicateError);
    });

    it('дубль на уровне БД при подмене проверки домена (цена с тем же видом и периодом)', async () => {
        const record = await load('ПРГ-0001');
        const price = record?.offers.find((o) => o.id === seed.programOfferId)?.prices[0];
        if (record === null || price === undefined) throw new Error('нет данных');
        await expect(
            db.store.inTransaction((tx) =>
                tx.applyChange(record, {
                    record,
                    operations: [
                        {
                            type: 'insert-price',
                            offerId: seed.programOfferId,
                            price: { ...price, id: '00000000-0000-4000-8000-000000000001' },
                        },
                    ],
                }),
            ),
        ).rejects.toBeInstanceOf(CatalogEditDuplicateError);
    });

    describe('bumpMark', () => {
        const at = new Date('2026-12-01T10:00:00Z');
        const bump = (expected: number, isDeleted?: boolean): Promise<boolean> =>
            db.store.inTransaction((tx) =>
                tx.bumpMark(
                    'program',
                    'ПРГ-0001',
                    RecordVersion.of(expected),
                    { userId: seed.userId },
                    at,
                    isDeleted,
                ),
            );

        it('первая правка создаёт отметку версии 2', async () => {
            expect(await bump(1)).toBe(true);
            const record = await load('ПРГ-0001');
            expect(record?.version.value).toBe(2);
            expect(record?.mark.updatedBy).toBe(seed.userId);
            expect(record?.mark.updatedAt?.toISOString()).toBe(at.toISOString());
        });

        it('следующая правка поднимает версию, устаревшая версия даёт false без изменений', async () => {
            expect(await bump(1)).toBe(true);
            expect(await bump(1)).toBe(false);
            expect(await bump(5)).toBe(false);
            expect(await bump(2)).toBe(true);
            expect((await load('ПРГ-0001'))?.version.value).toBe(3);
        });

        it('isDeleted сохраняется в отметке', async () => {
            expect(await bump(1, true)).toBe(true);
            const row = await db.client.query<{ is_deleted: boolean }>(
                `SELECT is_deleted FROM catalog_editor_marks WHERE entity_key = 'ПРГ-0001'`,
            );
            expect(row.rows[0].is_deleted).toBe(true);
        });

        it('конфликт версий двух транзакций: вторая получает false, первая побеждает', async () => {
            let releaseFirst: () => void = () => undefined;
            const gate = new Promise<void>((resolve) => {
                releaseFirst = resolve;
            });
            let firstDone: () => void = () => undefined;
            const firstBumped = new Promise<void>((resolve) => {
                firstDone = resolve;
            });
            const first = db.store.inTransaction(async (tx) => {
                await tx.loadRecordForUpdate('ПРГ-0001');
                const ok = await tx.bumpMark(
                    'program',
                    'ПРГ-0001',
                    RecordVersion.of(1),
                    { userId: seed.userId },
                    at,
                );
                firstDone();
                await gate;
                return ok;
            });
            await firstBumped;
            // Вторая транзакция ждёт FOR UPDATE записи, пока первая не завершится.
            const second = db.store.inTransaction(async (tx) => {
                await tx.loadRecordForUpdate('ПРГ-0001');
                return tx.bumpMark(
                    'program',
                    'ПРГ-0001',
                    RecordVersion.of(1),
                    { userId: seed.userId },
                    at,
                );
            });
            await new Promise((r) => setTimeout(r, 200));
            releaseFirst();
            expect(await first).toBe(true);
            expect(await second).toBe(false);
            expect((await load('ПРГ-0001'))?.version.value).toBe(2);
        });
    });
});
