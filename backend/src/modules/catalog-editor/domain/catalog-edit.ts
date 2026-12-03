import { randomUUID } from 'node:crypto';
import type {
    CatalogDictionaries,
    DictionaryKey,
} from '../../price-policy-rag/domain/catalog-dictionaries';
import type { CourseTariff } from '../../price-policy-rag/domain/catalog-plan';
import {
    infoSectionsOf,
    INFO_SECTION_MAX_LENGTH,
    type CatalogRecord,
    type CatalogRecordExam,
    type CatalogRecordFields,
    type CatalogRecordInfo,
    type CatalogRecordOffer,
    type CatalogRecordPrice,
    type CourseFields,
    type ProgramFields,
} from './catalog-record';
import {
    CatalogEditConflictError,
    CatalogEditDuplicateError,
    CatalogEditValidationError,
    CatalogExamNotFoundError,
    CatalogOfferNotFoundError,
    CatalogPriceNotFoundError,
} from './errors';
import { PriceAmount } from './price-amount';

const PROGRAM_FIELD_KEYS = [
    'specialization',
    'direction',
    'profile',
    'faculty',
    'directionCode',
    'level',
    'governmentSupport',
    'organisationId',
    'qualificationDiploma',
    'presentation',
    'curriculum',
    'notes',
    'qualificationProjectId',
] as const;

const COURSE_FIELD_KEYS = [
    'name',
    'direction',
    'courseKind',
    'organisationId',
    'document',
    'presentation',
    'curriculum',
    'notes',
] as const;

export const COURSE_TARIFFS: readonly CourseTariff[] = ['default', 'basic', 'optima', 'premium'];
export const PROGRAM_PRICE_PERIODS = ['first_year', 'next_years'] as const;
export const PROGRAM_PRICE_KINDS = ['standard', 'job_guarantee'] as const;
export const COURSE_PRICE_KINDS = ['full', 'installment', 'lump_sum'] as const;
export const EXAM_KINDS = ['required', 'choice', 'all', 'audition'] as const;

/** Значения полей записи в команде: `undefined` - не менять, `null` или пустая строка - очистить. */
export type RecordFieldsPatch = Readonly<Record<string, unknown>>;

export interface OfferInput {
    readonly studyFormat?: string | null;
    readonly admissionBase?: string | null;
    readonly tariff?: string | null;
    readonly duration?: string | null;
    readonly hours?: number | null;
    readonly notes?: string | null;
}

export interface PriceInput {
    readonly period?: string | null;
    readonly kind?: string;
    readonly amount?: number;
}

export interface ExamInput {
    readonly admissionBase?: string | null;
    readonly kind?: string;
    readonly text?: string;
}

interface CommandBase {
    readonly expectedVersion: number;
}

export type CatalogEditCommand =
    | (CommandBase & {
          readonly type: 'update-record';
          readonly fields?: RecordFieldsPatch;
          readonly info?: Readonly<Record<string, string | null>>;
      })
    | (CommandBase & { readonly type: 'add-offer'; readonly offer: OfferInput })
    | (CommandBase & {
          readonly type: 'update-offer';
          readonly offerId: string;
          readonly patch: OfferInput;
      })
    | (CommandBase & { readonly type: 'remove-offer'; readonly offerId: string })
    | (CommandBase & {
          readonly type: 'add-price';
          readonly offerId: string;
          readonly price: PriceInput;
      })
    | (CommandBase & {
          readonly type: 'update-price';
          readonly offerId: string;
          readonly priceId: string;
          readonly patch: PriceInput;
      })
    | (CommandBase & {
          readonly type: 'remove-price';
          readonly offerId: string;
          readonly priceId: string;
      })
    | (CommandBase & { readonly type: 'add-exam'; readonly exam: ExamInput })
    | (CommandBase & {
          readonly type: 'update-exam';
          readonly examId: string;
          readonly patch: ExamInput;
      })
    | (CommandBase & { readonly type: 'remove-exam'; readonly examId: string });

/** Что записать в БД: инфраструктура применяет операции к таблицам. */
export type CatalogEditOperation =
    | {
          readonly type: 'update-fields';
          readonly fields: CatalogRecordFields;
          readonly qualificationProjectId: string | null;
      }
    | {
          readonly type: 'upsert-info';
          readonly created: boolean;
          readonly info: CatalogRecordInfo;
      }
    | { readonly type: 'insert-offer'; readonly offer: CatalogRecordOffer }
    | { readonly type: 'update-offer'; readonly offer: CatalogRecordOffer }
    | { readonly type: 'delete-offer'; readonly offerId: string }
    | {
          readonly type: 'insert-price';
          readonly offerId: string;
          readonly price: CatalogRecordPrice;
      }
    | {
          readonly type: 'update-price';
          readonly offerId: string;
          readonly price: CatalogRecordPrice;
      }
    | { readonly type: 'delete-price'; readonly priceId: string }
    | { readonly type: 'insert-exam'; readonly exam: CatalogRecordExam }
    | { readonly type: 'update-exam'; readonly exam: CatalogRecordExam }
    | { readonly type: 'delete-exam'; readonly examId: string };

/** Результат проверки: запись после правки (версию поднимает отметка) и операции записи. */
export interface CatalogEditChange {
    readonly record: CatalogRecord;
    readonly operations: readonly CatalogEditOperation[];
}

type Errors = Record<string, string>;

function isBlank(value: string | null | undefined): boolean {
    return value === null || value === undefined || value === '';
}

function must<T>(value: T | undefined): T {
    if (value === undefined) throw new Error('внутренняя ошибка: значение не определено');
    return value;
}

function fail(errors: Errors): void {
    if (Object.keys(errors).length > 0) {
        throw new CatalogEditValidationError(errors);
    }
}

/** Строка: trim, пустая - null; не строка - ошибка. */
function text(value: unknown, field: string, errors: Errors): string | null | undefined {
    if (value === undefined) return undefined;
    if (value === null) return null;
    if (typeof value !== 'string') {
        errors[field] = `${field}: ожидается строка`;
        return undefined;
    }
    const trimmed = value.trim();
    return trimmed === '' ? null : trimmed;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Идентификатор организации или проекта: trim, пустая - null, иначе формат UUID. */
function uuidText(value: unknown, field: string, errors: Errors): string | null | undefined {
    const normalized = text(value, field, errors);
    if (normalized !== null && normalized !== undefined && !UUID_PATTERN.test(normalized)) {
        errors[field] = `${field}: ожидается идентификатор (UUID)`;
        return undefined;
    }
    return normalized;
}

function code(
    value: unknown,
    field: string,
    key: DictionaryKey,
    dictionaries: CatalogDictionaries,
    errors: Errors,
): string | null | undefined {
    const normalized = text(value, field, errors);
    if (
        normalized !== null &&
        normalized !== undefined &&
        normalized !== '' &&
        !dictionaries.codes[key].includes(normalized)
    ) {
        errors[field] = `${field}: нет значения «${normalized}» в справочнике`;
        return undefined;
    }
    return normalized;
}

function oneOf<T extends string>(
    value: unknown,
    allowed: readonly T[],
    field: string,
    errors: Errors,
): T | undefined {
    if (typeof value === 'string' && (allowed as readonly string[]).includes(value)) {
        return value as T;
    }
    errors[field] = `${field}: допустимо ${allowed.join(', ')}`;
    return undefined;
}

function amountOf(value: unknown, errors: Errors): PriceAmount | undefined {
    if (typeof value !== 'number') {
        errors.amount = 'amount: ожидается число';
        return undefined;
    }
    try {
        return PriceAmount.of(value);
    } catch (e) {
        if (e instanceof CatalogEditValidationError) {
            Object.assign(errors, e.fieldErrors);
            return undefined;
        }
        throw e;
    }
}

function same<T>(a: T | null, b: T | null): boolean {
    return (a ?? null) === (b ?? null);
}

function findOffer(record: CatalogRecord, offerId: string): CatalogRecordOffer {
    const offer = record.offers.find((o) => o.id === offerId);
    if (!offer) throw new CatalogOfferNotFoundError(offerId);
    return offer;
}

function replaceOffer(
    record: CatalogRecord,
    offerId: string,
    next: CatalogRecordOffer,
): CatalogRecord {
    return { ...record, offers: record.offers.map((o) => (o.id === offerId ? next : o)) };
}

function updateRecord(
    record: CatalogRecord,
    command: Extract<CatalogEditCommand, { type: 'update-record' }>,
    dictionaries: CatalogDictionaries,
    newId: () => string,
): CatalogEditChange {
    const errors: Errors = {};
    const fieldsPatch = command.fields ?? {};
    const infoPatch = command.info ?? {};
    if (Object.keys(fieldsPatch).length === 0 && Object.keys(infoPatch).length === 0) {
        throw new CatalogEditValidationError({ _: 'нет полей для изменения' });
    }
    const isProgram = record.ownerType === 'program';
    const allowed: readonly string[] = isProgram ? PROGRAM_FIELD_KEYS : COURSE_FIELD_KEYS;
    const patch: Record<string, unknown> = {};
    let projectId = record.qualificationProjectId;

    for (const [key, value] of Object.entries(fieldsPatch)) {
        if (value === undefined) continue;
        if (!allowed.includes(key)) {
            errors[key] = `${key}: поле недоступно для этой записи`;
            continue;
        }
        if (key === 'governmentSupport') {
            if (typeof value === 'boolean') patch[key] = value;
            else errors[key] = `${key}: ожидается true или false`;
        } else if (key === 'level') {
            const v = code(value, key, 'programLevels', dictionaries, errors);
            if (v !== undefined) patch[key] = v;
        } else if (key === 'courseKind') {
            const v = code(value, key, 'courseKinds', dictionaries, errors);
            if (v !== undefined) patch[key] = v;
        } else if (key === 'qualificationProjectId') {
            const v = uuidText(value, key, errors);
            if (v !== undefined) projectId = v;
        } else if (key === 'organisationId') {
            const v = uuidText(value, key, errors);
            if (v !== undefined) patch[key] = v;
        } else {
            const v = text(value, key, errors);
            if (v !== undefined) patch[key] = v;
        }
    }

    const merged = { ...record.fields, ...patch } as ProgramFields & CourseFields;
    if (isProgram && isBlank(merged.specialization) && isBlank(merged.direction)) {
        errors.specialization = 'нужна специализация или направление';
    }
    if (!isProgram && !merged.name) {
        errors.name = 'название курса обязательно';
    }

    const sections = infoSectionsOf(record.ownerType);
    const infoChanges: Record<string, string | null> = {};
    for (const [section, value] of Object.entries(infoPatch)) {
        const field = `info.${section}`;
        if (!sections.includes(section)) {
            errors[field] = `${field}: нет такого раздела описания`;
            continue;
        }
        const v = text(value, field, errors);
        if (v === undefined) continue;
        if (v !== null && v.length > INFO_SECTION_MAX_LENGTH) {
            errors[field] = `${field}: не длиннее ${String(INFO_SECTION_MAX_LENGTH)} символов`;
            continue;
        }
        infoChanges[section] = v;
    }
    fail(errors);

    const operations: CatalogEditOperation[] = [];
    let next: CatalogRecord = record;
    if (Object.keys(patch).length > 0 || projectId !== record.qualificationProjectId) {
        next = {
            ...next,
            fields: merged,
            qualificationProjectId: projectId,
        };
        operations.push({
            type: 'update-fields',
            fields: next.fields,
            qualificationProjectId: projectId,
        });
    }
    if (Object.keys(infoChanges).length > 0) {
        const existing = record.info;
        const sectionsNow = { ...(existing?.sections ?? {}), ...infoChanges };
        const hasContent = Object.values(sectionsNow).some((v) => !isBlank(v));
        if (existing || hasContent) {
            const info: CatalogRecordInfo = { id: existing?.id ?? newId(), sections: sectionsNow };
            next = { ...next, info };
            operations.push({ type: 'upsert-info', created: !existing, info });
        }
    }
    return { record: next, operations };
}

function buildOffer(
    record: CatalogRecord,
    id: string,
    base: CatalogRecordOffer | null,
    input: OfferInput,
    dictionaries: CatalogDictionaries,
): CatalogRecordOffer {
    const errors: Errors = {};
    const isProgram = record.ownerType === 'program';
    /** `undefined` - не менять; `null` (в т.ч. из пустой строки) - очистить. */
    const pick = <T>(parsed: T | undefined, current: T): T =>
        // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- null = «очистить»
        parsed === undefined ? current : parsed;
    const cur = base ?? {
        studyFormatCode: null,
        admissionBaseCode: null,
        tariff: isProgram ? null : 'default',
        duration: null,
        hours: null,
        notes: null,
        prices: [] as readonly CatalogRecordPrice[],
    };

    const studyFormatCode = pick(
        code(input.studyFormat, 'studyFormat', 'studyFormats', dictionaries, errors),
        cur.studyFormatCode,
    );
    const duration = pick(text(input.duration, 'duration', errors), cur.duration);
    const notes = pick(text(input.notes, 'notes', errors), cur.notes);
    let admissionBaseCode = cur.admissionBaseCode;
    let tariff = cur.tariff;
    let hours = cur.hours;

    if (isProgram) {
        admissionBaseCode = pick(
            code(input.admissionBase, 'admissionBase', 'admissionBases', dictionaries, errors),
            cur.admissionBaseCode,
        );
        if (input.tariff != null) errors.tariff = 'tariff: только у варианта курса';
        if (input.hours != null) errors.hours = 'hours: только у варианта курса';
        if (isBlank(studyFormatCode))
            errors.studyFormat = 'studyFormat: форма обучения обязательна';
    } else {
        if (input.admissionBase != null) {
            errors.admissionBase = 'admissionBase: только у варианта программы';
        }
        if (input.tariff !== undefined) {
            tariff = oneOf(input.tariff, COURSE_TARIFFS, 'tariff', errors) ?? tariff;
        }
        if (input.hours !== undefined && input.hours !== null) {
            if (!Number.isInteger(input.hours) || input.hours <= 0) {
                errors.hours = 'hours: целое число больше 0';
            } else {
                hours = input.hours;
            }
        } else if (input.hours === null) {
            hours = null;
        }
    }
    fail(errors);

    const offer: CatalogRecordOffer = {
        id,
        studyFormatCode,
        admissionBaseCode,
        tariff,
        duration,
        hours,
        notes,
        prices: cur.prices,
    };
    const duplicate = record.offers.some(
        (o) =>
            o.id !== id &&
            (isProgram
                ? same(o.studyFormatCode, offer.studyFormatCode) &&
                  same(o.admissionBaseCode, offer.admissionBaseCode)
                : o.tariff === offer.tariff && same(o.studyFormatCode, offer.studyFormatCode)),
    );
    if (duplicate) {
        throw new CatalogEditDuplicateError(
            isProgram ? 'вариант с той же формой и основой' : 'вариант с тем же тарифом и формой',
        );
    }
    return offer;
}

function buildPrice(
    record: CatalogRecord,
    offer: CatalogRecordOffer,
    id: string,
    base: CatalogRecordPrice | null,
    input: PriceInput,
): CatalogRecordPrice {
    const errors: Errors = {};
    const isProgram = record.ownerType === 'program';
    let kind = base?.kind;
    let period = base?.period ?? null;
    let amount = base?.amount;

    if (input.kind !== undefined || !base) {
        kind = oneOf(
            input.kind,
            isProgram ? PROGRAM_PRICE_KINDS : COURSE_PRICE_KINDS,
            'kind',
            errors,
        );
    }
    if (isProgram) {
        if (input.period !== undefined || !base) {
            period = oneOf(input.period, PROGRAM_PRICE_PERIODS, 'period', errors) ?? null;
        }
    } else if (input.period != null) {
        errors.period = 'period: только у цены программы';
    }
    if (input.amount !== undefined || !base) {
        amount = amountOf(input.amount, errors);
    }
    fail(errors);

    const price: CatalogRecordPrice = {
        id,
        kind: must(kind),
        period,
        amount: must(amount),
    };
    const duplicate = offer.prices.some(
        (p) => p.id !== id && p.kind === price.kind && same(p.period, price.period),
    );
    if (duplicate) {
        throw new CatalogEditDuplicateError(
            isProgram ? 'цена с тем же периодом и видом' : 'цена того же вида',
        );
    }
    return price;
}

function buildExam(
    record: CatalogRecord,
    id: string,
    base: CatalogRecordExam | null,
    input: ExamInput,
    dictionaries: CatalogDictionaries,
): CatalogRecordExam {
    if (record.ownerType !== 'program') {
        throw new CatalogEditValidationError({
            exams: 'вступительные испытания только у программы',
        });
    }
    const errors: Errors = {};
    const parsedBase = code(
        input.admissionBase,
        'admissionBase',
        'admissionBases',
        dictionaries,
        errors,
    );
    const admissionBaseCode =
        parsedBase === undefined ? (base?.admissionBaseCode ?? null) : parsedBase;
    let kind = base?.kind;
    if (input.kind !== undefined || !base) kind = oneOf(input.kind, EXAM_KINDS, 'kind', errors);
    let examText = base?.text;
    if (input.text !== undefined || !base) {
        const t = text(input.text, 'text', errors);
        if (t === null || t === undefined || t === '') {
            if (!('text' in errors)) errors.text = 'text: текст обязателен';
        } else {
            examText = t;
        }
    }
    fail(errors);

    const exam: CatalogRecordExam = {
        id,
        admissionBaseCode,
        kind: must(kind),
        text: must(examText),
    };
    const duplicate = record.exams.some(
        (e) =>
            e.id !== id &&
            e.kind === exam.kind &&
            same(e.admissionBaseCode, exam.admissionBaseCode),
    );
    if (duplicate) throw new CatalogEditDuplicateError('испытание с той же основой и видом');
    return exam;
}

/**
 * Проверяет команду против записи и справочников. Чистая функция: запись не меняется,
 * версию поднимает отметка (`bumpMark`). `newId` - генератор id новых вариантов, цен, испытаний.
 */
export function applyCatalogEdit(
    record: CatalogRecord,
    command: CatalogEditCommand,
    dictionaries: CatalogDictionaries,
    newId: () => string = randomUUID,
): CatalogEditChange {
    if (command.expectedVersion !== record.version.value) {
        throw new CatalogEditConflictError(command.expectedVersion, record.version.value);
    }
    switch (command.type) {
        case 'update-record':
            return updateRecord(record, command, dictionaries, newId);
        case 'add-offer': {
            const offer = buildOffer(record, newId(), null, command.offer, dictionaries);
            return {
                record: { ...record, offers: [...record.offers, offer] },
                operations: [{ type: 'insert-offer', offer }],
            };
        }
        case 'update-offer': {
            const current = findOffer(record, command.offerId);
            const offer = buildOffer(record, current.id, current, command.patch, dictionaries);
            return {
                record: replaceOffer(record, current.id, offer),
                operations: [{ type: 'update-offer', offer }],
            };
        }
        case 'remove-offer': {
            const current = findOffer(record, command.offerId);
            return {
                record: { ...record, offers: record.offers.filter((o) => o.id !== current.id) },
                operations: [{ type: 'delete-offer', offerId: current.id }],
            };
        }
        case 'add-price': {
            const offer = findOffer(record, command.offerId);
            const price = buildPrice(record, offer, newId(), null, command.price);
            return {
                record: replaceOffer(record, offer.id, {
                    ...offer,
                    prices: [...offer.prices, price],
                }),
                operations: [{ type: 'insert-price', offerId: offer.id, price }],
            };
        }
        case 'update-price': {
            const offer = findOffer(record, command.offerId);
            const current = offer.prices.find((p) => p.id === command.priceId);
            if (!current) throw new CatalogPriceNotFoundError(command.priceId);
            const price = buildPrice(record, offer, current.id, current, command.patch);
            return {
                record: replaceOffer(record, offer.id, {
                    ...offer,
                    prices: offer.prices.map((p) => (p.id === price.id ? price : p)),
                }),
                operations: [{ type: 'update-price', offerId: offer.id, price }],
            };
        }
        case 'remove-price': {
            const offer = findOffer(record, command.offerId);
            if (!offer.prices.some((p) => p.id === command.priceId)) {
                throw new CatalogPriceNotFoundError(command.priceId);
            }
            return {
                record: replaceOffer(record, offer.id, {
                    ...offer,
                    prices: offer.prices.filter((p) => p.id !== command.priceId),
                }),
                operations: [{ type: 'delete-price', priceId: command.priceId }],
            };
        }
        case 'add-exam': {
            const exam = buildExam(record, newId(), null, command.exam, dictionaries);
            return {
                record: { ...record, exams: [...record.exams, exam] },
                operations: [{ type: 'insert-exam', exam }],
            };
        }
        case 'update-exam': {
            const current = record.exams.find((e) => e.id === command.examId);
            if (!current) throw new CatalogExamNotFoundError(command.examId);
            const exam = buildExam(record, current.id, current, command.patch, dictionaries);
            return {
                record: {
                    ...record,
                    exams: record.exams.map((e) => (e.id === exam.id ? exam : e)),
                },
                operations: [{ type: 'update-exam', exam }],
            };
        }
        case 'remove-exam': {
            if (!record.exams.some((e) => e.id === command.examId)) {
                throw new CatalogExamNotFoundError(command.examId);
            }
            return {
                record: { ...record, exams: record.exams.filter((e) => e.id !== command.examId) },
                operations: [{ type: 'delete-exam', examId: command.examId }],
            };
        }
    }
}
