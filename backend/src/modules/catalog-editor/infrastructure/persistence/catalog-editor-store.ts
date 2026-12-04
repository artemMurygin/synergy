import { randomUUID } from 'node:crypto';
import {
    sql,
    type DatabasePool,
    type DatabaseTransactionConnection,
    type FragmentSqlToken,
} from 'slonik';
import { z } from 'zod';
import type { CatalogDictionaries } from '../../../price-policy-rag/domain/catalog-dictionaries';
import type {
    CatalogPlan,
    CourseInfoRow,
    CourseOfferRow,
    CoursePriceRow,
    CourseRow,
    OfferPriceRow,
    OrganisationRow,
    ProgramExamRow,
    ProgramInfoRow,
    ProgramOfferRow,
    ProgramRow,
} from '../../../price-policy-rag/domain/catalog-plan';
import type { SearchDocumentDraft } from '../../../price-policy-rag/domain/search-document';
import type { CatalogEditChange, CatalogEditOperation } from '../../domain/catalog-edit';
import type { CatalogEditor } from '../../domain/catalog-editor';
import {
    infoSectionsOf,
    nextSourceId,
    type CatalogRecord,
    type CatalogRecordExam,
    type CatalogRecordFields,
    type CatalogRecordInfo,
    type CatalogRecordOffer,
    type CatalogRecordPrice,
    type CourseFields,
    type ProgramFields,
    type RecordKind,
} from '../../domain/catalog-record';
import { unmarkedEntity, type EntityMark, type EntityType } from '../../domain/entity-mark';
import { CatalogEditDuplicateError, CatalogEditValidationError } from '../../domain/errors';
import { PriceAmount } from '../../domain/price-amount';
import { queryOne } from './row-parse';
import {
    CatalogEditorStorePort,
    type CatalogEditorTransaction,
    type NewRecordInfo,
} from '../../domain/ports/catalog-editor-store.port';
import { RecordVersion } from '../../domain/record-version';

const text = z.string().nullable();
const programRow = z.object({
    id: z.string(),
    source_id: z.string(),
    organization_id: text,
    level: text,
    has_government_support: z.boolean(),
    specialization: text,
    direction: text,
    profile: text,
    faculty: text,
    direction_code: text,
    qualification_diploma: text,
    qualification_project_id: text,
    product_presentation: text,
    curriculum: text,
    program_info_id: text,
    notes: text,
});
const courseRow = z.object({
    id: z.string(),
    source_id: z.string(),
    organization_id: text,
    course_kind: text,
    name: z.string(),
    direction: text,
    document: text,
    curriculum: text,
    product_presentation: text,
    course_info_id: text,
    notes: text,
});
const infoRow = z.record(z.string(), z.string().nullable());
const offerRow = z.object({
    id: z.string(),
    study_format: text,
    admission_base: text,
    tariff: text,
    duration: text,
    hours: z.number().int().nullable(),
    notes: text,
});
const priceRow = z.object({
    id: z.string(),
    offer_id: z.string(),
    period: text,
    kind: z.string(),
    amount: z.string(),
});
const examRow = z.object({
    id: z.string(),
    admission_base: text,
    kind: z.string(),
    text: z.string(),
});
const markRow = z.object({
    version: z.number().int(),
    updated_at: z.number().nullable(),
    updated_by: text,
    updated_by_login: text,
    is_deleted: z.boolean(),
});
const sourceIdRow = z.object({ source_id: z.string() });
const countRow = z.object({ count: z.coerce.number().int() });
const hashRow = z.object({ content_hash: z.string(), summary: z.string() });

type Connection = DatabaseTransactionConnection;

/** `ARRAY_AGG`-free: безопасное имя колонки раздела описания (`studyProcess` -> `study_process`). */
function infoColumn(section: string): string {
    return section.replace(/[A-Z]/g, (ch) => `_${ch.toLowerCase()}`);
}

function infoColumns(kind: RecordKind): readonly { section: string; column: string }[] {
    return infoSectionsOf(kind).map((section) => ({ section, column: infoColumn(section) }));
}

function infoTable(kind: RecordKind): string {
    return kind === 'program' ? 'program_info' : 'course_info';
}

function priceKindPeriod(period: CatalogRecordPrice['period']): OfferPriceRow['period'] {
    if (period === null) throw new Error('у цены программы нет периода');
    return period;
}

function isUniqueViolation(error: unknown): boolean {
    let current: unknown = error;
    for (let depth = 0; depth < 4 && current !== null && typeof current === 'object'; depth += 1) {
        const candidate = current as { code?: unknown; name?: unknown; cause?: unknown };
        if (
            candidate.code === '23505' ||
            candidate.name === 'UniqueIntegrityConstraintViolationError'
        ) {
            return true;
        }
        current = candidate.cause;
    }
    return false;
}

/** Текст нарушения внешнего ключа (23503) из цепочки причин; не FK - `null`. */
function foreignKeyViolationText(error: unknown): string | null {
    let current: unknown = error;
    for (let depth = 0; depth < 4 && current !== null && typeof current === 'object'; depth += 1) {
        const candidate = current as {
            code?: unknown;
            name?: unknown;
            constraint?: unknown;
            detail?: unknown;
            message?: unknown;
            cause?: unknown;
        };
        if (
            candidate.code === '23503' ||
            candidate.name === 'ForeignKeyIntegrityConstraintViolationError'
        ) {
            return [candidate.constraint, candidate.detail, candidate.message]
                .filter((part): part is string => typeof part === 'string')
                .join(' ');
        }
        current = candidate.cause;
    }
    return null;
}

/** Нарушение FK при записи полей -> ошибка валидации по полю (несуществующая организация/проект). */
function asReferenceValidationError(error: unknown): CatalogEditValidationError | null {
    const violation = foreignKeyViolationText(error);
    if (violation === null) return null;
    if (/organi[sz]ation/i.test(violation)) {
        return new CatalogEditValidationError({
            organisationId: 'organisationId: организация не найдена',
        });
    }
    if (/qualification_project/i.test(violation)) {
        return new CatalogEditValidationError({
            qualificationProjectId: 'qualificationProjectId: проект «Квалификация» не найден',
        });
    }
    return null;
}

function duplicateOf(operation: CatalogEditOperation, kind: RecordKind): string {
    switch (operation.type) {
        case 'insert-offer':
        case 'update-offer':
            return kind === 'program'
                ? 'вариант с той же формой и основой'
                : 'вариант с тем же тарифом и формой';
        case 'insert-price':
        case 'update-price':
            return 'цена с таким видом и периодом';
        case 'insert-exam':
        case 'update-exam':
            return 'испытание с такой основой и видом';
        case 'update-fields':
        case 'upsert-info':
        case 'delete-offer':
        case 'delete-price':
        case 'delete-exam':
            return 'запись с такими значениями';
    }
}

const codeId = (table: string, value: string | null): FragmentSqlToken =>
    value === null
        ? sql.fragment`NULL`
        : sql.fragment`(SELECT id FROM ${sql.identifier([table])} WHERE code = ${value})`;

/** Чтение справочников в транзакции редактора: подставляется при сборке модуля. */
export type CatalogDictionariesLoader = (connection: Connection) => Promise<CatalogDictionaries>;

class Transaction implements CatalogEditorTransaction {
    constructor(
        private readonly tx: Connection,
        private readonly loadDictionaries: CatalogDictionariesLoader,
    ) {}

    async readDictionaries(): Promise<CatalogDictionaries> {
        return this.loadDictionaries(this.tx);
    }

    // ---- чтение агрегата ----

    async loadRecordForUpdate(sourceId: string): Promise<CatalogRecord | null> {
        return this.loadRecord(sourceId, true);
    }

    private async loadRecord(sourceId: string, forUpdate: boolean): Promise<CatalogRecord | null> {
        const lock = forUpdate ? sql.fragment`FOR UPDATE OF p` : sql.fragment``;
        const program = await this.tx.maybeOne(sql.type(programRow)`
            SELECT p.id, p.source_id, p.organization_id, l.code AS level, p.has_government_support,
                   p.specialization, p.direction, p.profile, p.faculty, p.direction_code,
                   p.qualification_diploma, p.qualification_project_id, p.product_presentation,
                   p.curriculum, p.program_info_id, p.notes
            FROM programs p LEFT JOIN program_levels l ON l.id = p.program_level_id
            WHERE p.source_id = ${sourceId} ${lock}`);
        if (program !== null) {
            const fields: ProgramFields = {
                specialization: program.specialization,
                direction: program.direction,
                profile: program.profile,
                faculty: program.faculty,
                directionCode: program.direction_code,
                level: program.level,
                governmentSupport: program.has_government_support,
                organisationId: program.organization_id,
                qualificationDiploma: program.qualification_diploma,
                presentation: program.product_presentation,
                curriculum: program.curriculum,
                notes: program.notes,
            };
            return this.assemble(
                'program',
                program.id,
                program.source_id,
                fields,
                program.program_info_id,
                program.qualification_project_id,
            );
        }
        const courseLock = forUpdate ? sql.fragment`FOR UPDATE OF c` : sql.fragment``;
        const course = await this.tx.maybeOne(sql.type(courseRow)`
            SELECT c.id, c.source_id, c.organization_id, k.code AS course_kind, c.name, c.direction,
                   c.document, c.curriculum, c.product_presentation, c.course_info_id, c.notes
            FROM courses c LEFT JOIN course_kinds k ON k.id = c.course_kind_id
            WHERE c.source_id = ${sourceId} ${courseLock}`);
        if (course === null) return null;
        const fields: CourseFields = {
            name: course.name,
            direction: course.direction,
            courseKind: course.course_kind,
            organisationId: course.organization_id,
            document: course.document,
            presentation: course.product_presentation,
            curriculum: course.curriculum,
            notes: course.notes,
        };
        return this.assemble(
            'course',
            course.id,
            course.source_id,
            fields,
            course.course_info_id,
            null,
        );
    }

    private async assemble(
        kind: RecordKind,
        ownerId: string,
        sourceId: string,
        fields: CatalogRecordFields,
        infoId: string | null,
        qualificationProjectId: string | null,
    ): Promise<CatalogRecord> {
        const [info, offers, exams, mark] = await Promise.all([
            this.loadInfo(kind, infoId),
            this.loadOffers(kind, ownerId),
            kind === 'program' ? this.loadExams(ownerId) : Promise.resolve([]),
            this.loadMark(kind, sourceId),
        ]);
        return {
            ownerType: kind,
            ownerId,
            sourceId,
            version: mark.version,
            fields,
            info,
            offers,
            exams,
            qualificationProjectId,
            mark,
        };
    }

    private async loadInfo(
        kind: RecordKind,
        infoId: string | null,
    ): Promise<CatalogRecordInfo | null> {
        if (infoId === null) return null;
        const columns = infoColumns(kind);
        const row = await this.tx.maybeOne(sql.type(infoRow)`
            SELECT ${sql.join(
                columns.map(({ column }) => sql.identifier([column])),
                sql.fragment`, `,
            )}
            FROM ${sql.identifier([infoTable(kind)])} WHERE id = ${infoId}`);
        if (row === null) return null;
        return {
            id: infoId,
            sections: Object.fromEntries(
                columns.map(({ section, column }) => [section, row[column] ?? null]),
            ),
        };
    }

    private async loadOffers(kind: RecordKind, ownerId: string): Promise<CatalogRecordOffer[]> {
        const isProgram = kind === 'program';
        const offers = isProgram
            ? await this.tx.any(sql.type(offerRow)`
                SELECT o.id, f.code AS study_format, b.code AS admission_base, NULL::text AS tariff,
                       o.duration, NULL::int AS hours, o.notes
                FROM program_offers o
                JOIN study_formats f ON f.id = o.study_format_id
                LEFT JOIN admission_bases b ON b.id = o.admission_base_id
                WHERE o.program_id = ${ownerId}
                ORDER BY f.sort_order, f.id, b.sort_order NULLS LAST, b.id NULLS LAST`)
            : await this.tx.any(sql.type(offerRow)`
                SELECT o.id, f.code AS study_format, NULL::text AS admission_base, o.tariff,
                       o.duration, o.hours, o.notes
                FROM course_offers o
                LEFT JOIN study_formats f ON f.id = o.study_format_id
                WHERE o.course_id = ${ownerId}
                ORDER BY array_position(ARRAY['default','basic','optima','premium'], o.tariff),
                         f.sort_order NULLS LAST, f.id NULLS LAST`);
        if (offers.length === 0) return [];
        const offerIds = offers.map((o) => o.id);
        const prices = isProgram
            ? await this.tx.any(sql.type(priceRow)`
                SELECT id, offer_id, period, kind, amount::text AS amount FROM offer_prices
                WHERE offer_id = ANY(${sql.array(offerIds, 'uuid')}) ORDER BY period, kind`)
            : await this.tx.any(sql.type(priceRow)`
                SELECT id, course_offer_id AS offer_id, NULL::text AS period, kind, amount::text AS amount
                FROM course_prices
                WHERE course_offer_id = ANY(${sql.array(offerIds, 'uuid')})
                ORDER BY array_position(ARRAY['full','installment','lump_sum'], kind)`);
        return offers.map((offer) => ({
            id: offer.id,
            studyFormatCode: offer.study_format,
            admissionBaseCode: offer.admission_base,
            tariff: offer.tariff as CatalogRecordOffer['tariff'],
            duration: offer.duration,
            hours: offer.hours,
            notes: offer.notes,
            prices: prices
                .filter((price) => price.offer_id === offer.id)
                .map((price): CatalogRecordPrice => ({
                    id: price.id,
                    kind: price.kind as CatalogRecordPrice['kind'],
                    period: price.period as CatalogRecordPrice['period'],
                    amount: PriceAmount.of(Number(price.amount)),
                })),
        }));
    }

    private async loadExams(programId: string): Promise<CatalogRecordExam[]> {
        const rows = await this.tx.any(sql.type(examRow)`
            SELECT e.id, b.code AS admission_base, e.kind, e.text
            FROM program_exams e LEFT JOIN admission_bases b ON b.id = e.admission_base_id
            WHERE e.program_id = ${programId}
            ORDER BY b.sort_order NULLS LAST, b.id NULLS LAST,
                     array_position(ARRAY['required','choice','all','audition'], e.kind)`);
        return rows.map((row) => ({
            id: row.id,
            admissionBaseCode: row.admission_base,
            kind: row.kind as CatalogRecordExam['kind'],
            text: row.text,
        }));
    }

    private async loadMark(entityType: EntityType, entityKey: string): Promise<EntityMark> {
        const row = await this.tx.maybeOne(sql.type(markRow)`
            SELECT m.version, m.updated_at, m.updated_by::text AS updated_by,
                   au.login AS updated_by_login, m.is_deleted
            FROM catalog_editor_marks m
            LEFT JOIN auth_users au ON au.id = m.updated_by
            WHERE m.entity_type = ${entityType} AND m.entity_key = ${entityKey}`);
        if (row === null) return unmarkedEntity(entityType, entityKey);
        return {
            entityType,
            entityKey,
            version: RecordVersion.of(row.version),
            updatedAt: row.updated_at === null ? null : new Date(row.updated_at),
            updatedBy: row.updated_by,
            updatedByLogin: row.updated_by_login,
            isDeleted: row.is_deleted,
        };
    }

    // ---- запись ----

    async applyChange(record: CatalogRecord, change: CatalogEditChange): Promise<void> {
        for (const operation of change.operations) {
            try {
                await this.applyOperation(record, operation);
            } catch (error) {
                if (isUniqueViolation(error)) {
                    throw new CatalogEditDuplicateError(duplicateOf(operation, record.ownerType));
                }
                throw asReferenceValidationError(error) ?? error;
            }
        }
    }

    private async applyOperation(record: CatalogRecord, op: CatalogEditOperation): Promise<void> {
        const isProgram = record.ownerType === 'program';
        const offerTable = isProgram ? 'program_offers' : 'course_offers';
        const priceTable = isProgram ? 'offer_prices' : 'course_prices';
        switch (op.type) {
            case 'update-fields':
                await this.updateFields(record, op.fields, op.qualificationProjectId);
                return;
            case 'upsert-info':
                await this.upsertInfo(record, op.created, op.info);
                return;
            case 'insert-offer': {
                const o = op.offer;
                if (isProgram) {
                    await this.tx.query(sql.unsafe`
                        INSERT INTO program_offers (id, program_id, study_format_id, admission_base_id, duration, notes)
                        VALUES (${o.id}, ${record.ownerId}, ${codeId('study_formats', o.studyFormatCode)},
                                ${codeId('admission_bases', o.admissionBaseCode)}, ${o.duration}, ${o.notes})`);
                } else {
                    await this.tx.query(sql.unsafe`
                        INSERT INTO course_offers (id, course_id, tariff, study_format_id, duration, hours, notes)
                        VALUES (${o.id}, ${record.ownerId}, ${o.tariff ?? 'default'},
                                ${codeId('study_formats', o.studyFormatCode)}, ${o.duration}, ${o.hours}, ${o.notes})`);
                }
                return;
            }
            case 'update-offer': {
                const o = op.offer;
                if (isProgram) {
                    await this.tx.query(sql.unsafe`
                        UPDATE program_offers
                        SET study_format_id = ${codeId('study_formats', o.studyFormatCode)},
                            admission_base_id = ${codeId('admission_bases', o.admissionBaseCode)},
                            duration = ${o.duration}, notes = ${o.notes}
                        WHERE id = ${o.id}`);
                } else {
                    await this.tx.query(sql.unsafe`
                        UPDATE course_offers
                        SET tariff = ${o.tariff ?? 'default'},
                            study_format_id = ${codeId('study_formats', o.studyFormatCode)},
                            duration = ${o.duration}, hours = ${o.hours}, notes = ${o.notes}
                        WHERE id = ${o.id}`);
                }
                return;
            }
            case 'delete-offer':
                await this.tx.query(
                    sql.unsafe`DELETE FROM ${sql.identifier([offerTable])} WHERE id = ${op.offerId}`,
                );
                return;
            case 'insert-price': {
                const p = op.price;
                if (isProgram) {
                    await this.tx.query(sql.unsafe`
                        INSERT INTO offer_prices (id, offer_id, period, kind, amount)
                        VALUES (${p.id}, ${op.offerId}, ${p.period}, ${p.kind}, ${p.amount.rubles})`);
                } else {
                    await this.tx.query(sql.unsafe`
                        INSERT INTO course_prices (id, course_offer_id, kind, amount)
                        VALUES (${p.id}, ${op.offerId}, ${p.kind}, ${p.amount.rubles})`);
                }
                return;
            }
            case 'update-price': {
                const p = op.price;
                if (isProgram) {
                    await this.tx.query(sql.unsafe`
                        UPDATE offer_prices SET period = ${p.period}, kind = ${p.kind}, amount = ${p.amount.rubles}
                        WHERE id = ${p.id}`);
                } else {
                    await this.tx.query(sql.unsafe`
                        UPDATE course_prices SET kind = ${p.kind}, amount = ${p.amount.rubles}
                        WHERE id = ${p.id}`);
                }
                return;
            }
            case 'delete-price':
                await this.tx.query(
                    sql.unsafe`DELETE FROM ${sql.identifier([priceTable])} WHERE id = ${op.priceId}`,
                );
                return;
            case 'insert-exam': {
                const e = op.exam;
                await this.tx.query(sql.unsafe`
                    INSERT INTO program_exams (id, program_id, admission_base_id, kind, text)
                    VALUES (${e.id}, ${record.ownerId}, ${codeId('admission_bases', e.admissionBaseCode)},
                            ${e.kind}, ${e.text})`);
                return;
            }
            case 'update-exam': {
                const e = op.exam;
                await this.tx.query(sql.unsafe`
                    UPDATE program_exams
                    SET admission_base_id = ${codeId('admission_bases', e.admissionBaseCode)},
                        kind = ${e.kind}, text = ${e.text}
                    WHERE id = ${e.id}`);
                return;
            }
            case 'delete-exam':
                await this.tx.query(sql.unsafe`DELETE FROM program_exams WHERE id = ${op.examId}`);
                return;
        }
    }

    private async updateFields(
        record: CatalogRecord,
        fields: CatalogRecordFields,
        qualificationProjectId: string | null,
    ): Promise<void> {
        if (record.ownerType === 'program') {
            const f = fields as ProgramFields;
            await this.tx.query(sql.unsafe`
                UPDATE programs SET
                    program_level_id = ${codeId('program_levels', f.level)},
                    has_government_support = ${f.governmentSupport},
                    organization_id = ${f.organisationId},
                    specialization = ${f.specialization}, direction = ${f.direction},
                    profile = ${f.profile}, faculty = ${f.faculty}, direction_code = ${f.directionCode},
                    qualification_diploma = ${f.qualificationDiploma},
                    qualification_project_id = ${qualificationProjectId},
                    product_presentation = ${f.presentation}, curriculum = ${f.curriculum},
                    notes = ${f.notes}
                WHERE id = ${record.ownerId}`);
            return;
        }
        const f = fields as CourseFields;
        await this.tx.query(sql.unsafe`
            UPDATE courses SET
                course_kind_id = ${codeId('course_kinds', f.courseKind)},
                organization_id = ${f.organisationId},
                name = ${f.name}, direction = ${f.direction}, document = ${f.document},
                product_presentation = ${f.presentation}, curriculum = ${f.curriculum},
                notes = ${f.notes}
            WHERE id = ${record.ownerId}`);
    }

    private async upsertInfo(
        record: CatalogRecord,
        created: boolean,
        info: CatalogRecordInfo,
    ): Promise<void> {
        const kind = record.ownerType;
        const columns = infoColumns(kind);
        const table = sql.identifier([infoTable(kind)]);
        const value = (section: string): string | null => info.sections[section] ?? null;
        if (created) {
            await this.tx.query(sql.unsafe`
                INSERT INTO ${table} (id, ${sql.join(
                    columns.map(({ column }) => sql.identifier([column])),
                    sql.fragment`, `,
                )})
                VALUES (${info.id}, ${sql.join(
                    columns.map(({ section }) => sql.fragment`${value(section)}`),
                    sql.fragment`, `,
                )})`);
            const owner = kind === 'program' ? 'programs' : 'courses';
            const link = kind === 'program' ? 'program_info_id' : 'course_info_id';
            await this.tx.query(sql.unsafe`
                UPDATE ${sql.identifier([owner])} SET ${sql.identifier([link])} = ${info.id}
                WHERE id = ${record.ownerId}`);
            return;
        }
        const owner = sql.identifier([kind === 'program' ? 'programs' : 'courses']);
        const link = sql.identifier([kind === 'program' ? 'program_info_id' : 'course_info_id']);
        // Загрузчик делит строку описания между записями с одинаковым текстом: правим копию.
        const shared = await queryOne(
            this.tx,
            countRow,
            sql.unsafe`SELECT count(*) AS count FROM ${owner} WHERE ${link} = ${info.id}`,
        );
        if (shared.count > 1) {
            const copyId = randomUUID();
            await this.tx.query(sql.unsafe`
                INSERT INTO ${table} (id, ${sql.join(
                    columns.map(({ column }) => sql.identifier([column])),
                    sql.fragment`, `,
                )})
                VALUES (${copyId}, ${sql.join(
                    columns.map(({ section }) => sql.fragment`${value(section)}`),
                    sql.fragment`, `,
                )})`);
            await this.tx.query(sql.unsafe`
                UPDATE ${owner} SET ${link} = ${copyId} WHERE id = ${record.ownerId}`);
            return;
        }
        await this.tx.query(sql.unsafe`
            UPDATE ${table} SET ${sql.join(
                columns.map(
                    ({ section, column }) =>
                        sql.fragment`${sql.identifier([column])} = ${value(section)}`,
                ),
                sql.fragment`, `,
            )}
            WHERE id = ${info.id}`);
    }

    async userLogin(userId: string): Promise<string | null> {
        const row = await this.tx.maybeOne(
            sql.type(z.object({ login: z.string() }))`
                SELECT login FROM auth_users WHERE id = ${userId}::uuid`,
        );
        return row?.login ?? null;
    }

    async bumpMark(
        entityType: EntityType,
        entityKey: string,
        expected: RecordVersion,
        editor: CatalogEditor,
        at: Date,
        isDeleted = false,
    ): Promise<boolean> {
        const updated = await this.tx.query(sql.unsafe`
            UPDATE catalog_editor_marks
            SET version = version + 1, updated_at = ${at.toISOString()}::timestamptz,
                updated_by = ${editor.userId}::uuid, is_deleted = ${isDeleted}
            WHERE entity_type = ${entityType} AND entity_key = ${entityKey}
                AND version = ${expected.value}`);
        if (updated.rowCount > 0) return true;
        // Нет строки = версия 1: вставка допустима только при expected = 1; гонку закрывает PK.
        if (expected.value !== 1) return false;
        const inserted = await this.tx.query(sql.unsafe`
            INSERT INTO catalog_editor_marks (entity_type, entity_key, version, updated_at, updated_by, is_deleted)
            VALUES (${entityType}, ${entityKey}, 2, ${at.toISOString()}::timestamptz,
                    ${editor.userId}::uuid, ${isDeleted})
            ON CONFLICT (entity_type, entity_key) DO NOTHING`);
        return inserted.rowCount > 0;
    }

    // ---- документ и план ----

    async loadRecordPlan(ownerType: RecordKind, ownerId: string): Promise<CatalogPlan> {
        const empty: CatalogPlan = {
            organisations: [],
            qualificationProjects: [],
            programInfos: [],
            programs: [],
            programOffers: [],
            offerPrices: [],
            programExams: [],
            courseInfos: [],
            courses: [],
            courseOffers: [],
            coursePrices: [],
            searchDocuments: [],
            warnings: [],
        };
        const sourceRow = await this.tx.maybeOne(sql.type(sourceIdRow)`
            SELECT source_id FROM ${sql.identifier([ownerType === 'program' ? 'programs' : 'courses'])}
            WHERE id = ${ownerId}`);
        if (sourceRow === null) return empty;
        const record = await this.loadRecord(sourceRow.source_id, false);
        if (record === null) return empty;
        const organisations: OrganisationRow[] = [];
        const orgId = record.fields.organisationId;
        if (orgId !== null) {
            const org = await this.tx.maybeOne(
                sql.type(z.object({ id: z.string(), name: z.string(), notes: text }))`
                    SELECT id, name, notes FROM organisation WHERE id = ${orgId}`,
            );
            if (org !== null) organisations.push(org);
        }
        if (record.ownerType === 'program') {
            const f = record.fields as ProgramFields;
            const infoId = record.info?.id ?? null;
            const program: ProgramRow = {
                id: record.ownerId,
                sourceId: record.sourceId,
                organisationId: f.organisationId,
                levelCode: f.level,
                hasGovernmentSupport: f.governmentSupport,
                specialization: f.specialization,
                direction: f.direction,
                profile: f.profile,
                faculty: f.faculty,
                directionCode: f.directionCode,
                qualificationDiploma: f.qualificationDiploma,
                qualificationProjectId: record.qualificationProjectId,
                productPresentation: f.presentation,
                curriculum: f.curriculum,
                programInfoId: infoId,
                notes: f.notes,
            };
            const programOffers: ProgramOfferRow[] = record.offers.map((o) => ({
                id: o.id,
                programId: record.ownerId,
                studyFormatCode: o.studyFormatCode ?? '',
                admissionBaseCode: o.admissionBaseCode,
                duration: o.duration,
                notes: o.notes,
            }));
            const offerPrices: OfferPriceRow[] = record.offers.flatMap((o) =>
                o.prices.map((p) => ({
                    id: p.id,
                    offerId: o.id,
                    period: priceKindPeriod(p.period),
                    kind: p.kind as OfferPriceRow['kind'],
                    amount: p.amount.rubles,
                })),
            );
            const programExams: ProgramExamRow[] = record.exams.map((e) => ({
                id: e.id,
                programId: record.ownerId,
                admissionBaseCode: e.admissionBaseCode,
                kind: e.kind,
                text: e.text,
            }));
            const programInfos: ProgramInfoRow[] =
                record.info === null
                    ? []
                    : [
                          {
                              id: record.info.id,
                              ...(record.info.sections as Omit<ProgramInfoRow, 'id'>),
                          },
                      ];
            return {
                ...empty,
                organisations,
                programInfos,
                programs: [program],
                programOffers,
                offerPrices,
                programExams,
            };
        }
        const f = record.fields as CourseFields;
        const course: CourseRow = {
            id: record.ownerId,
            sourceIds: [record.sourceId],
            organisationId: f.organisationId,
            kindCode: f.courseKind,
            name: f.name,
            direction: f.direction,
            document: f.document,
            curriculum: f.curriculum,
            productPresentation: f.presentation,
            courseInfoId: record.info?.id ?? null,
            notes: f.notes,
        };
        const courseOffers: CourseOfferRow[] = record.offers.map((o) => ({
            id: o.id,
            courseId: record.ownerId,
            tariff: o.tariff ?? 'default',
            studyFormatCode: o.studyFormatCode,
            duration: o.duration,
            hours: o.hours,
            notes: o.notes,
        }));
        const coursePrices: CoursePriceRow[] = record.offers.flatMap((o) =>
            o.prices.map((p) => ({
                id: p.id,
                courseOfferId: o.id,
                kind: p.kind as CoursePriceRow['kind'],
                amount: p.amount.rubles,
            })),
        );
        const courseInfos: CourseInfoRow[] =
            record.info === null
                ? []
                : [{ id: record.info.id, ...(record.info.sections as Omit<CourseInfoRow, 'id'>) }];
        return {
            ...empty,
            organisations,
            courseInfos,
            courses: [course],
            courseOffers,
            coursePrices,
        };
    }

    async upsertSearchDocument(draft: SearchDocumentDraft): Promise<{ isContentChanged: boolean }> {
        const current = await this.tx.maybeOne(sql.type(hashRow)`
            SELECT content_hash, summary FROM search_documents
            WHERE owner_type = ${draft.ownerType} AND owner_id = ${draft.ownerId} FOR UPDATE`);
        if (current === null) {
            await this.tx.query(sql.unsafe`
                INSERT INTO search_documents (owner_type, owner_id, summary, content_hash)
                VALUES (${draft.ownerType}, ${draft.ownerId}, ${draft.summary}, ${draft.contentHash})`);
            return { isContentChanged: true };
        }
        if (current.content_hash === draft.contentHash) {
            if (current.summary !== draft.summary) {
                await this.tx.query(sql.unsafe`
                    UPDATE search_documents SET summary = ${draft.summary}
                    WHERE owner_type = ${draft.ownerType} AND owner_id = ${draft.ownerId}`);
            }
            return { isContentChanged: false };
        }
        await this.tx.query(sql.unsafe`
            UPDATE search_documents
            SET summary = ${draft.summary}, content_hash = ${draft.contentHash},
                embedding = NULL, embedding_model = NULL, updated_at = now()
            WHERE owner_type = ${draft.ownerType} AND owner_id = ${draft.ownerId}`);
        return { isContentChanged: true };
    }

    // ---- создание и удаление ----

    async maxSourceId(kind: RecordKind): Promise<string | null> {
        await this.tx.query(
            sql.unsafe`SELECT pg_advisory_xact_lock(hashtext('catalog-editor:source-id:' || ${kind}::text))`,
        );
        const table = kind === 'program' ? 'programs' : 'courses';
        const prefix = kind === 'program' ? 'ПРГ' : 'КРС';
        const row = await this.tx.maybeOne(sql.type(sourceIdRow)`
            SELECT source_id FROM (
                SELECT source_id FROM ${sql.identifier([table])}
                UNION ALL
                SELECT entity_key AS source_id FROM catalog_editor_marks WHERE entity_type = ${kind}
            ) ids
            WHERE source_id ~ ${`^${prefix}-[0-9]+$`}
            ORDER BY substring(source_id from '[0-9]+$')::bigint DESC
            LIMIT 1`);
        return row?.source_id ?? null;
    }

    async insertRecord(
        kind: RecordKind,
        fields: CatalogRecordFields,
        info: NewRecordInfo | null,
        qualificationProjectId: string | null = null,
    ): Promise<CatalogRecord> {
        const sourceId = nextSourceId(kind, await this.maxSourceId(kind));
        const id = randomUUID();
        const hasInfo =
            info !== null && Object.values(info).some((v) => v !== null && v.trim() !== '');
        const infoId = hasInfo ? randomUUID() : null;
        if (infoId !== null) {
            const columns = infoColumns(kind);
            await this.tx.query(sql.unsafe`
                INSERT INTO ${sql.identifier([infoTable(kind)])} (id, ${sql.join(
                    columns.map(({ column }) => sql.identifier([column])),
                    sql.fragment`, `,
                )})
                VALUES (${infoId}, ${sql.join(
                    columns.map(({ section }) => sql.fragment`${info?.[section] ?? null}`),
                    sql.fragment`, `,
                )})`);
        }
        try {
            await this.insertOwner(kind, fields, sourceId, id, infoId, qualificationProjectId);
        } catch (error) {
            throw asReferenceValidationError(error) ?? error;
        }
        const created = await this.loadRecord(sourceId, false);
        if (created === null) throw new Error(`запись ${sourceId} не найдена после создания`);
        return created;
    }

    private async insertOwner(
        kind: RecordKind,
        fields: CatalogRecordFields,
        sourceId: string,
        id: string,
        infoId: string | null,
        qualificationProjectId: string | null,
    ): Promise<void> {
        if (kind === 'program') {
            const f = fields as ProgramFields;
            await this.tx.query(sql.unsafe`
                INSERT INTO programs (id, source_id, organization_id, program_level_id, has_government_support,
                    specialization, direction, profile, faculty, direction_code, qualification_diploma,
                    qualification_project_id, product_presentation, curriculum, program_info_id, notes)
                VALUES (${id}, ${sourceId}, ${f.organisationId}, ${codeId('program_levels', f.level)},
                    ${f.governmentSupport}, ${f.specialization}, ${f.direction}, ${f.profile}, ${f.faculty},
                    ${f.directionCode}, ${f.qualificationDiploma}, ${qualificationProjectId},
                    ${f.presentation}, ${f.curriculum}, ${infoId}, ${f.notes})`);
        } else {
            const f = fields as CourseFields;
            await this.tx.query(sql.unsafe`
                INSERT INTO courses (id, source_id, organization_id, course_kind_id, name, direction,
                    document, curriculum, product_presentation, course_info_id, notes)
                VALUES (${id}, ${sourceId}, ${f.organisationId}, ${codeId('course_kinds', f.courseKind)},
                    ${f.name}, ${f.direction}, ${f.document}, ${f.curriculum}, ${f.presentation},
                    ${infoId}, ${f.notes})`);
        }
    }

    async deleteRecord(record: CatalogRecord): Promise<void> {
        // Варианты, цены и испытания уходят каскадом по FK.
        const table = record.ownerType === 'program' ? 'programs' : 'courses';
        await this.tx.query(
            sql.unsafe`DELETE FROM ${sql.identifier([table])} WHERE id = ${record.ownerId}`,
        );
        await this.tx.query(sql.unsafe`
            DELETE FROM search_documents
            WHERE owner_type = ${record.ownerType} AND owner_id = ${record.ownerId}`);
        if (record.info !== null) {
            // Строку описания может делить другая запись (дедупликация загрузчика): её не трогаем.
            const link = record.ownerType === 'program' ? 'program_info_id' : 'course_info_id';
            await this.tx.query(sql.unsafe`
                DELETE FROM ${sql.identifier([infoTable(record.ownerType)])}
                WHERE id = ${record.info.id}
                  AND NOT EXISTS (
                      SELECT 1 FROM ${sql.identifier([table])} WHERE ${sql.identifier([link])} = ${record.info.id}
                  )`);
        }
    }
}

/** Slonik-хранилище редактора каталога (D7): транзакция с shared lock загрузчика. */
export class CatalogEditorStore extends CatalogEditorStorePort {
    constructor(
        private readonly pool: DatabasePool,
        private readonly loadDictionaries: CatalogDictionariesLoader,
    ) {
        super();
    }

    async inTransaction<T>(work: (tx: CatalogEditorTransaction) => Promise<T>): Promise<T> {
        return this.pool.transaction(async (connection) => {
            await connection.query(
                sql.unsafe`SELECT pg_advisory_xact_lock_shared(hashtext('catalog-load'))`,
            );
            return work(new Transaction(connection, this.loadDictionaries));
        });
    }
}
