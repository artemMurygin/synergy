import { describe, expect, it } from 'vitest';
import { applyCatalogEdit } from '../../domain/catalog-edit';
import type { CatalogRecord, CatalogRecordOffer } from '../../domain/catalog-record';
import {
    CatalogEditConflictError,
    CatalogEditDuplicateError,
    CatalogEditValidationError,
    CatalogExamNotFoundError,
    CatalogOfferNotFoundError,
    CatalogPriceNotFoundError,
} from '../../domain/errors';
import { PriceAmount } from '../../domain/price-amount';
import { createCourseRecord, createProgramRecord, DICTIONARIES } from './catalog-record.fixtures';

const FORM = DICTIONARIES.codes.studyFormats[0];
const FORM2 = DICTIONARIES.codes.studyFormats[1];
const BASE = DICTIONARIES.codes.admissionBases[0];
const BASE2 = DICTIONARIES.codes.admissionBases[1];

function programOffer(over: Partial<CatalogRecordOffer> = {}): CatalogRecordOffer {
    return {
        id: 'o1',
        studyFormatCode: FORM,
        admissionBaseCode: BASE,
        tariff: null,
        duration: null,
        hours: null,
        notes: null,
        prices: [{ id: 'p1', kind: 'standard', period: 'first_year', amount: PriceAmount.of(100) }],
        ...over,
    };
}

function courseOffer(over: Partial<CatalogRecordOffer> = {}): CatalogRecordOffer {
    return {
        id: 'c1',
        studyFormatCode: FORM,
        admissionBaseCode: null,
        tariff: 'basic',
        duration: null,
        hours: 72,
        notes: null,
        prices: [{ id: 'cp1', kind: 'full', period: null, amount: PriceAmount.of(5000) }],
        ...over,
    };
}

const prog = (): CatalogRecord => createProgramRecord({ offers: [programOffer()] });
const crs = (): CatalogRecord => createCourseRecord({ offers: [courseOffer()] });
const ids = () => {
    let n = 0;
    return () => `new-${String(++n)}`;
};

function fieldErrorsOf(fn: () => unknown): Record<string, string> {
    try {
        fn();
    } catch (e) {
        expect(e).toBeInstanceOf(CatalogEditValidationError);
        return (e as CatalogEditValidationError).fieldErrors;
    }
    throw new Error('ожидалась CatalogEditValidationError');
}

describe('applyCatalogEdit: варианты', () => {
    it('добавляет вариант программы без цен', () => {
        const change = applyCatalogEdit(
            prog(),
            {
                type: 'add-offer',
                expectedVersion: 1,
                offer: { studyFormat: FORM2, admissionBase: BASE, duration: ' 4 года ' },
            },
            DICTIONARIES,
            ids(),
        );
        expect(change.record.offers).toHaveLength(2);
        expect(change.record.offers[1]).toMatchObject({
            id: 'new-1',
            studyFormatCode: FORM2,
            duration: '4 года',
            prices: [],
        });
    });

    it('дубль формы + основы - Duplicate', () => {
        expect(() =>
            applyCatalogEdit(
                prog(),
                {
                    type: 'add-offer',
                    expectedVersion: 1,
                    offer: { studyFormat: FORM, admissionBase: BASE },
                },
                DICTIONARIES,
            ),
        ).toThrow(CatalogEditDuplicateError);
    });

    it('основа null и основа с кодом - разные варианты', () => {
        const change = applyCatalogEdit(
            prog(),
            { type: 'add-offer', expectedVersion: 1, offer: { studyFormat: FORM } },
            DICTIONARIES,
        );
        expect(change.record.offers).toHaveLength(2);
    });

    it('форма программы обязательна, коды проверяются', () => {
        expect(
            fieldErrorsOf(() =>
                applyCatalogEdit(
                    prog(),
                    { type: 'add-offer', expectedVersion: 1, offer: {} },
                    DICTIONARIES,
                ),
            ),
        ).toHaveProperty('studyFormat');
        const errors = fieldErrorsOf(() =>
            applyCatalogEdit(
                prog(),
                {
                    type: 'add-offer',
                    expectedVersion: 1,
                    offer: { studyFormat: 'zzz', admissionBase: 'yyy' },
                },
                DICTIONARIES,
            ),
        );
        expect(errors).toHaveProperty('studyFormat');
        expect(errors).toHaveProperty('admissionBase');
    });

    it('тариф курса из четырёх, часы - целое > 0', () => {
        expect(
            fieldErrorsOf(() =>
                applyCatalogEdit(
                    crs(),
                    {
                        type: 'add-offer',
                        expectedVersion: 1,
                        offer: { tariff: 'vip', studyFormat: FORM2 },
                    },
                    DICTIONARIES,
                ),
            ),
        ).toHaveProperty('tariff');
        for (const hours of [0, -5, 1.5]) {
            expect(
                fieldErrorsOf(() =>
                    applyCatalogEdit(
                        crs(),
                        {
                            type: 'add-offer',
                            expectedVersion: 1,
                            offer: { tariff: 'premium', hours },
                        },
                        DICTIONARIES,
                    ),
                ),
            ).toHaveProperty('hours');
        }
        const ok = applyCatalogEdit(
            crs(),
            { type: 'add-offer', expectedVersion: 1, offer: { tariff: 'premium', hours: 40 } },
            DICTIONARIES,
        );
        expect(ok.record.offers[1]).toMatchObject({ tariff: 'premium', hours: 40 });
    });

    it('дубль тарифа + формы курса - Duplicate', () => {
        expect(() =>
            applyCatalogEdit(
                crs(),
                {
                    type: 'add-offer',
                    expectedVersion: 1,
                    offer: { tariff: 'basic', studyFormat: FORM },
                },
                DICTIONARIES,
            ),
        ).toThrow(CatalogEditDuplicateError);
    });

    it('обновляет вариант; сам себе не дубль; в дубль другого - ошибка', () => {
        const record = createProgramRecord({
            offers: [programOffer(), programOffer({ id: 'o2', admissionBaseCode: BASE2 })],
        });
        const same = applyCatalogEdit(
            record,
            {
                type: 'update-offer',
                expectedVersion: 1,
                offerId: 'o1',
                patch: { duration: '5 лет' },
            },
            DICTIONARIES,
        );
        expect(same.record.offers[0]).toMatchObject({ duration: '5 лет', admissionBaseCode: BASE });
        expect(() =>
            applyCatalogEdit(
                record,
                {
                    type: 'update-offer',
                    expectedVersion: 1,
                    offerId: 'o2',
                    patch: { admissionBase: BASE },
                },
                DICTIONARIES,
            ),
        ).toThrow(CatalogEditDuplicateError);
    });

    it('update-offer: null и пустая строка очищают поля варианта программы', () => {
        const record = createProgramRecord({
            offers: [programOffer({ duration: '4 года', notes: 'Проф. СПО' })],
        });
        const change = applyCatalogEdit(
            record,
            {
                type: 'update-offer',
                expectedVersion: 1,
                offerId: 'o1',
                patch: { notes: '', admissionBase: null, duration: '  ' },
            },
            DICTIONARIES,
        );
        expect(change.record.offers[0]).toMatchObject({
            notes: null,
            admissionBaseCode: null,
            duration: null,
            studyFormatCode: FORM,
        });
    });

    it('update-offer: studyFormat курса можно очистить, прочее не трогается', () => {
        const change = applyCatalogEdit(
            crs(),
            {
                type: 'update-offer',
                expectedVersion: 1,
                offerId: 'c1',
                patch: { studyFormat: null },
            },
            DICTIONARIES,
        );
        expect(change.record.offers[0]).toMatchObject({ studyFormatCode: null, hours: 72 });
    });

    it('чужой offerId - not found', () => {
        for (const type of ['update-offer', 'remove-offer'] as const) {
            expect(() =>
                applyCatalogEdit(
                    prog(),
                    { type, expectedVersion: 1, offerId: 'x', patch: { notes: 'a' } },
                    DICTIONARIES,
                ),
            ).toThrow(CatalogOfferNotFoundError);
        }
    });

    it('удаление варианта удаляет его цены', () => {
        const change = applyCatalogEdit(
            prog(),
            { type: 'remove-offer', expectedVersion: 1, offerId: 'o1' },
            DICTIONARIES,
        );
        expect(change.record.offers).toEqual([]);
        expect(change.operations).toContainEqual({ type: 'delete-offer', offerId: 'o1' });
    });

    it('устаревшая версия - Conflict', () => {
        expect(() =>
            applyCatalogEdit(
                prog(),
                { type: 'remove-offer', expectedVersion: 2, offerId: 'o1' },
                DICTIONARIES,
            ),
        ).toThrow(CatalogEditConflictError);
    });
});

describe('applyCatalogEdit: цены', () => {
    it('добавляет цену программы', () => {
        const change = applyCatalogEdit(
            prog(),
            {
                type: 'add-price',
                expectedVersion: 1,
                offerId: 'o1',
                price: { period: 'next_years', kind: 'standard', amount: 120000.5 },
            },
            DICTIONARIES,
            ids(),
        );
        expect(change.record.offers[0]?.prices).toHaveLength(2);
        expect(change.record.offers[0]?.prices[1]).toMatchObject({
            id: 'new-1',
            period: 'next_years',
        });
        expect(change.record.offers[0]?.prices[1]?.amount.rubles).toBe(120000.5);
    });

    it('сумма: отрицательная, лишние знаки - ошибка amount', () => {
        for (const amount of [-100, 10.123, 1e11]) {
            expect(
                fieldErrorsOf(() =>
                    applyCatalogEdit(
                        prog(),
                        {
                            type: 'add-price',
                            expectedVersion: 1,
                            offerId: 'o1',
                            price: { period: 'next_years', kind: 'standard', amount },
                        },
                        DICTIONARIES,
                    ),
                ),
            ).toHaveProperty('amount');
        }
    });

    it('период и вид программы обязательны и из допустимых', () => {
        const errors = fieldErrorsOf(() =>
            applyCatalogEdit(
                prog(),
                {
                    type: 'add-price',
                    expectedVersion: 1,
                    offerId: 'o1',
                    price: { period: 'forever', kind: 'gold', amount: 1 },
                },
                DICTIONARIES,
            ),
        );
        expect(errors).toHaveProperty('period');
        expect(errors).toHaveProperty('kind');
    });

    it('дубль периода + вида программы - Duplicate', () => {
        expect(() =>
            applyCatalogEdit(
                prog(),
                {
                    type: 'add-price',
                    expectedVersion: 1,
                    offerId: 'o1',
                    price: { period: 'first_year', kind: 'standard', amount: 5 },
                },
                DICTIONARIES,
            ),
        ).toThrow(CatalogEditDuplicateError);
    });

    it('цена курса: вид из трёх; повтор вида - Duplicate', () => {
        expect(() =>
            applyCatalogEdit(
                crs(),
                {
                    type: 'add-price',
                    expectedVersion: 1,
                    offerId: 'c1',
                    price: { kind: 'full', amount: 1 },
                },
                DICTIONARIES,
            ),
        ).toThrow(CatalogEditDuplicateError);
        expect(
            fieldErrorsOf(() =>
                applyCatalogEdit(
                    crs(),
                    {
                        type: 'add-price',
                        expectedVersion: 1,
                        offerId: 'c1',
                        price: { kind: 'standard', amount: 1 },
                    },
                    DICTIONARIES,
                ),
            ),
        ).toHaveProperty('kind');
        const ok = applyCatalogEdit(
            crs(),
            {
                type: 'add-price',
                expectedVersion: 1,
                offerId: 'c1',
                price: { kind: 'installment', amount: 600 },
            },
            DICTIONARIES,
        );
        expect(ok.record.offers[0]?.prices).toHaveLength(2);
    });

    it('изменение суммы', () => {
        const change = applyCatalogEdit(
            prog(),
            {
                type: 'update-price',
                expectedVersion: 1,
                offerId: 'o1',
                priceId: 'p1',
                patch: { amount: 185000 },
            },
            DICTIONARIES,
        );
        expect(change.record.offers[0]?.prices[0]?.amount.rubles).toBe(185000);
        expect(change.record.offers[0]?.prices[0]?.kind).toBe('standard');
    });

    it('отрицательная сумма при изменении - amount, цена прежняя', () => {
        const record = prog();
        expect(
            fieldErrorsOf(() =>
                applyCatalogEdit(
                    record,
                    {
                        type: 'update-price',
                        expectedVersion: 1,
                        offerId: 'o1',
                        priceId: 'p1',
                        patch: { amount: -100 },
                    },
                    DICTIONARIES,
                ),
            ),
        ).toHaveProperty('amount');
        expect(record.offers[0]?.prices[0]?.amount.rubles).toBe(100);
    });

    it('чужие offerId и priceId - not found', () => {
        expect(() =>
            applyCatalogEdit(
                prog(),
                {
                    type: 'add-price',
                    expectedVersion: 1,
                    offerId: 'zz',
                    price: { period: 'first_year', kind: 'standard', amount: 1 },
                },
                DICTIONARIES,
            ),
        ).toThrow(CatalogOfferNotFoundError);
        expect(() =>
            applyCatalogEdit(
                prog(),
                {
                    type: 'update-price',
                    expectedVersion: 1,
                    offerId: 'o1',
                    priceId: 'zz',
                    patch: { amount: 1 },
                },
                DICTIONARIES,
            ),
        ).toThrow(CatalogPriceNotFoundError);
        expect(() =>
            applyCatalogEdit(
                prog(),
                { type: 'remove-price', expectedVersion: 1, offerId: 'o1', priceId: 'zz' },
                DICTIONARIES,
            ),
        ).toThrow(CatalogPriceNotFoundError);
    });

    it('цена другого варианта не находится через чужой offerId', () => {
        const record = createProgramRecord({
            offers: [
                programOffer(),
                programOffer({ id: 'o2', admissionBaseCode: BASE2, prices: [] }),
            ],
        });
        expect(() =>
            applyCatalogEdit(
                record,
                { type: 'remove-price', expectedVersion: 1, offerId: 'o2', priceId: 'p1' },
                DICTIONARIES,
            ),
        ).toThrow(CatalogPriceNotFoundError);
    });

    it('удаляет цену', () => {
        const change = applyCatalogEdit(
            prog(),
            { type: 'remove-price', expectedVersion: 1, offerId: 'o1', priceId: 'p1' },
            DICTIONARIES,
        );
        expect(change.record.offers[0]?.prices).toEqual([]);
        expect(change.operations).toContainEqual({ type: 'delete-price', priceId: 'p1' });
    });
});

describe('applyCatalogEdit: испытания', () => {
    const exam = { admissionBase: BASE, kind: 'required', text: ' Русский 40 ' };

    it('добавляет испытание программы', () => {
        const change = applyCatalogEdit(
            prog(),
            { type: 'add-exam', expectedVersion: 1, exam },
            DICTIONARIES,
            ids(),
        );
        expect(change.record.exams).toEqual([
            { id: 'new-1', admissionBaseCode: BASE, kind: 'required', text: 'Русский 40' },
        ]);
    });

    it('основа может отсутствовать', () => {
        const change = applyCatalogEdit(
            prog(),
            { type: 'add-exam', expectedVersion: 1, exam: { kind: 'audition', text: 'Рисунок' } },
            DICTIONARIES,
        );
        expect(change.record.exams[0]?.admissionBaseCode).toBeNull();
    });

    it('курс: испытание - ошибка валидации', () => {
        expect(() =>
            applyCatalogEdit(crs(), { type: 'add-exam', expectedVersion: 1, exam }, DICTIONARIES),
        ).toThrow(CatalogEditValidationError);
    });

    it('текст непустой, вид и основа допустимы', () => {
        const errors = fieldErrorsOf(() =>
            applyCatalogEdit(
                prog(),
                {
                    type: 'add-exam',
                    expectedVersion: 1,
                    exam: { admissionBase: 'q', kind: 'zzz', text: '  ' },
                },
                DICTIONARIES,
            ),
        );
        expect(errors).toHaveProperty('text');
        expect(errors).toHaveProperty('kind');
        expect(errors).toHaveProperty('admissionBase');
    });

    it('дубль основа + вид - Duplicate', () => {
        const record = createProgramRecord({
            exams: [{ id: 'e1', admissionBaseCode: BASE, kind: 'required', text: 'a' }],
        });
        expect(() =>
            applyCatalogEdit(record, { type: 'add-exam', expectedVersion: 1, exam }, DICTIONARIES),
        ).toThrow(CatalogEditDuplicateError);
    });

    it('обновление и удаление; чужой examId - not found', () => {
        const record = createProgramRecord({
            exams: [{ id: 'e1', admissionBaseCode: BASE, kind: 'required', text: 'a' }],
        });
        const upd = applyCatalogEdit(
            record,
            { type: 'update-exam', expectedVersion: 1, examId: 'e1', patch: { text: 'b' } },
            DICTIONARIES,
        );
        expect(upd.record.exams[0]?.text).toBe('b');
        const del = applyCatalogEdit(
            record,
            { type: 'remove-exam', expectedVersion: 1, examId: 'e1' },
            DICTIONARIES,
        );
        expect(del.record.exams).toEqual([]);
        for (const type of ['update-exam', 'remove-exam'] as const) {
            expect(() =>
                applyCatalogEdit(
                    record,
                    { type, expectedVersion: 1, examId: 'zz', patch: { text: 'b' } },
                    DICTIONARIES,
                ),
            ).toThrow(CatalogExamNotFoundError);
        }
    });
});
