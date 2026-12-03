import {
    ForeignKeyIntegrityConstraintViolationError,
    sql,
    UniqueIntegrityConstraintViolationError,
    type DatabasePool,
    type DatabaseTransactionConnection,
    type QuerySqlToken,
} from 'slonik';
import { z } from 'zod';
import { FORMAT_GROUP_CODES } from '../../../price-policy-rag/domain/search/format-groups';
import type { CatalogEditor } from '../../domain/catalog-editor';
import { type DictionaryKind } from '../../domain/dictionary-entry';
import { CatalogEditDuplicateError, CatalogEntityInUseError } from '../../domain/errors';
import type { EntityType } from '../../domain/entity-mark';
import {
    CatalogReferenceStorePort,
    type CatalogReferenceTransaction,
    type DictionaryEntryDraft,
    type LockedDictionaryEntry,
    type LockedOrganisation,
    type LockedProject,
} from '../../domain/ports/catalog-reference-store.port';
import { PriceAmount } from '../../domain/price-amount';
import type { QualificationProjectFields } from '../../domain/qualification-project';
import type { RecordVersion } from '../../domain/record-version';
import { queryMaybe, queryOne, queryRows } from './row-parse';
import { bumpEntityMark, readMark } from './entity-mark-sql';
import { DICTIONARY_TABLES, isOrganisationId, referenceRows, usageRows } from './entity-usage-sql';

const count = z.coerce.number().int();
const usageRow = z.object({ programs: count, courses: count });

const organisationRow = z.object({
    id: z.string(),
    name: z.string(),
    notes: z.string().nullable(),
});
const projectRow = z.object({
    id: z.string(),
    faculty: z.string().nullable(),
    name: z.string(),
    intro_speech: z.string().nullable(),
    price: z.coerce.number().nullable(),
    payment_options: z.string().nullable(),
    duration: z.string().nullable(),
    presentation: z.string().nullable(),
    curriculum: z.string().nullable(),
    brief: z.string().nullable(),
    notes: z.string().nullable(),
});
const dictionaryRow = z.object({
    id: count,
    code: z.string(),
    name: z.string(),
    sort_order: count,
});
const idRow = z.object({ id: z.string() });
const numericIdRow = z.object({ id: count });
const groupRow = z.object({ group_code: z.enum(FORMAT_GROUP_CODES) });

type Connection = DatabaseTransactionConnection;

class ReferenceTransaction implements CatalogReferenceTransaction {
    constructor(private readonly connection: Connection) {}

    private async usage(
        entity: 'organisation' | DictionaryKind,
        id: string | number,
    ): Promise<{ programs: number; courses: number }> {
        // Организация - записи (программы и курсы), значение справочника - ссылки (варианты, испытания).
        const rows =
            entity === 'organisation'
                ? usageRows(entity, sql.fragment`${String(id)}::uuid`)
                : referenceRows(entity, sql.fragment`${Number(id)}::smallint`);
        return queryOne(
            this.connection,
            usageRow,
            sql.unsafe`
            SELECT count(*) FILTER (WHERE kind = 'program') AS programs,
                   count(*) FILTER (WHERE kind = 'course') AS courses
            FROM (${rows}) usage
        `,
        );
    }

    private async countOf(query: QuerySqlToken): Promise<number> {
        const row = await queryOne(this.connection, z.object({ n: count }), query);
        return row.n;
    }

    async lockOrganisation(id: string): Promise<LockedOrganisation | null> {
        if (!isOrganisationId(id)) return null;
        const row = await queryMaybe(
            this.connection,
            organisationRow,
            sql.unsafe`
            SELECT id, name, notes FROM organisation WHERE id = ${id}::uuid FOR UPDATE
        `,
        );
        if (row === null) return null;
        const usage = await this.usage('organisation', row.id);
        return {
            id: row.id,
            name: row.name,
            notes: row.notes,
            programsCount: usage.programs,
            coursesCount: usage.courses,
            mark: await readMark(this.connection, 'organisation', row.id),
        };
    }

    async lockProject(id: string): Promise<LockedProject | null> {
        if (!isOrganisationId(id)) return null;
        const row = await queryMaybe(
            this.connection,
            projectRow,
            sql.unsafe`
            SELECT id, faculty, name, intro_speech, price, payment_options, duration,
                   presentation, curriculum, brief, notes
            FROM qualification_project WHERE id = ${id}::uuid FOR UPDATE
        `,
        );
        if (row === null) return null;
        const programs = await this.countOf(sql.unsafe`
            SELECT count(*) AS n FROM programs WHERE qualification_project_id = ${row.id}::uuid
        `);
        return {
            id: row.id,
            fields: {
                faculty: row.faculty,
                name: row.name,
                intro: row.intro_speech,
                price: row.price === null ? null : PriceAmount.of(row.price),
                paymentOptions: row.payment_options,
                duration: row.duration,
                presentation: row.presentation,
                curriculum: row.curriculum,
                shortDescription: row.brief,
                notes: row.notes,
            },
            programsCount: programs,
            mark: await readMark(this.connection, 'qualification_project', row.id),
        };
    }

    async lockDictionaryEntry(
        dictionary: DictionaryKind,
        id: number,
    ): Promise<LockedDictionaryEntry | null> {
        const table = sql.identifier([DICTIONARY_TABLES[dictionary]]);
        if (!Number.isInteger(id) || id < 1 || id > 32767) return null;
        const row = await queryMaybe(
            this.connection,
            dictionaryRow,
            sql.unsafe`
            SELECT id, code, name, sort_order FROM ${table} WHERE id = ${id} FOR UPDATE
        `,
        );
        if (row === null) return null;
        const usage = await this.usage(dictionary, row.id);
        const groups =
            dictionary === 'study_format'
                ? (
                      await queryRows(
                          this.connection,
                          groupRow,
                          sql.unsafe`
                          SELECT group_code FROM study_format_groups
                          WHERE study_format_id = ${row.id} ORDER BY group_code
                      `,
                      )
                  ).map((g) => g.group_code)
                : undefined;
        return {
            dictionary,
            entry: {
                id: row.id,
                code: row.code,
                name: row.name,
                sortOrder: row.sort_order,
                ...(groups === undefined ? {} : { groups }),
            },
            programsCount: usage.programs,
            coursesCount: usage.courses,
            mark: await readMark(this.connection, dictionary, String(row.id)),
        };
    }

    async saveOrganisation(input: { id: string | null; name: string }): Promise<string> {
        return this.translateDuplicate(`организация «${input.name}»`, async () => {
            if (input.id === null) {
                const row = await queryOne(
                    this.connection,
                    idRow,
                    sql.unsafe`
                    INSERT INTO organisation (name) VALUES (${input.name}) RETURNING id
                `,
                );
                return row.id;
            }
            await this.connection.query(sql.unsafe`
                UPDATE organisation SET name = ${input.name} WHERE id = ${input.id}::uuid
            `);
            return input.id;
        });
    }

    async saveProject(input: {
        id: string | null;
        fields: QualificationProjectFields;
    }): Promise<string> {
        const f = input.fields;
        const price = f.price === null ? null : f.price.rubles;
        return this.translateDuplicate(`проект «${f.name}»`, async () => {
            if (input.id === null) {
                const row = await queryOne(
                    this.connection,
                    idRow,
                    sql.unsafe`
                    INSERT INTO qualification_project
                        (faculty, name, intro_speech, price, payment_options, duration, presentation, curriculum, brief, notes)
                    VALUES (${f.faculty}, ${f.name}, ${f.intro}, ${price}, ${f.paymentOptions}, ${f.duration},
                            ${f.presentation}, ${f.curriculum}, ${f.shortDescription}, ${f.notes})
                    RETURNING id
                `,
                );
                return row.id;
            }
            await this.connection.query(sql.unsafe`
                UPDATE qualification_project
                SET faculty = ${f.faculty}, name = ${f.name}, intro_speech = ${f.intro}, price = ${price},
                    payment_options = ${f.paymentOptions}, duration = ${f.duration},
                    presentation = ${f.presentation}, curriculum = ${f.curriculum}, brief = ${f.shortDescription}, notes = ${f.notes}
                WHERE id = ${input.id}::uuid
            `);
            return input.id;
        });
    }

    async saveDictionaryEntry(
        dictionary: DictionaryKind,
        draft: DictionaryEntryDraft,
    ): Promise<number> {
        const table = sql.identifier([DICTIONARY_TABLES[dictionary]]);
        const id = await this.translateDuplicate(`код «${draft.code}»`, async () => {
            if (draft.id === null) {
                const row = await queryOne(
                    this.connection,
                    numericIdRow,
                    sql.unsafe`
                    INSERT INTO ${table} (code, name, sort_order)
                    VALUES (${draft.code}, ${draft.name}, ${draft.sortOrder})
                    RETURNING id
                `,
                );
                return row.id;
            }
            await this.connection.query(sql.unsafe`
                UPDATE ${table}
                SET code = ${draft.code}, name = ${draft.name}, sort_order = ${draft.sortOrder}
                WHERE id = ${draft.id}
            `);
            return draft.id;
        });
        if (dictionary === 'study_format' && draft.groups !== null) {
            await this.connection.query(
                sql.unsafe`DELETE FROM study_format_groups WHERE study_format_id = ${id}`,
            );
            if (draft.groups.length > 0) {
                await this.connection.query(sql.unsafe`
                    INSERT INTO study_format_groups (study_format_id, group_code)
                    SELECT ${id}, g FROM unnest(${sql.array([...draft.groups], 'text')}) AS g
                `);
            }
        }
        return id;
    }

    async deleteOrganisation(id: string): Promise<void> {
        const usage = await this.usage('organisation', id);
        await this.guardedDelete('организация', usage.programs + usage.courses, (connection) =>
            connection.query(sql.unsafe`DELETE FROM organisation WHERE id = ${id}::uuid`),
        );
    }

    async deleteProject(id: string): Promise<void> {
        // FK программ - ON DELETE SET NULL: ссылку нельзя оставить на откуп БД, считаем сами.
        const programs = await this.countOf(sql.unsafe`
            SELECT count(*) AS n FROM programs WHERE qualification_project_id = ${id}::uuid
        `);
        await this.guardedDelete('проект «Квалификация»', programs, (connection) =>
            connection.query(sql.unsafe`DELETE FROM qualification_project WHERE id = ${id}::uuid`),
        );
    }

    async deleteDictionaryEntry(dictionary: DictionaryKind, id: number): Promise<void> {
        const table = sql.identifier([DICTIONARY_TABLES[dictionary]]);
        const usage = await this.usage(dictionary, id);
        await this.guardedDelete(
            'значение справочника',
            usage.programs + usage.courses,
            (connection) => connection.query(sql.unsafe`DELETE FROM ${table} WHERE id = ${id}`),
        );
    }

    async bumpMark(
        entityType: EntityType,
        entityKey: string,
        expected: RecordVersion,
        editor: CatalogEditor,
        at: Date,
        isDeleted = false,
    ): Promise<boolean> {
        return bumpEntityMark(
            this.connection,
            entityType,
            entityKey,
            expected,
            editor,
            at,
            isDeleted,
        );
    }

    /** Удаление под savepoint: `23503` (ссылки, не замеченные подсчётом) - `CatalogEntityInUseError`. */
    private async guardedDelete(
        entity: string,
        usageCount: number,
        remove: (connection: Connection) => Promise<unknown>,
    ): Promise<void> {
        if (usageCount > 0) throw new CatalogEntityInUseError(entity, usageCount);
        try {
            await this.connection.transaction(async (savepoint) => {
                await remove(savepoint);
            });
        } catch (error) {
            if (error instanceof ForeignKeyIntegrityConstraintViolationError) {
                throw new CatalogEntityInUseError(entity, usageCount);
            }
            throw error;
        }
    }

    /** `23505` - `CatalogEditDuplicateError`. */
    private async translateDuplicate<T>(what: string, work: () => Promise<T>): Promise<T> {
        try {
            return await work();
        } catch (error) {
            if (error instanceof UniqueIntegrityConstraintViolationError) {
                throw new CatalogEditDuplicateError(what);
            }
            throw error;
        }
    }
}

/** Хранилище организаций, проектов и справочников: транзакция с shared lock загрузчика. */
export class CatalogReferenceStore extends CatalogReferenceStorePort {
    constructor(private readonly pool: DatabasePool) {
        super();
    }

    inTransaction<T>(work: (tx: CatalogReferenceTransaction) => Promise<T>): Promise<T> {
        return this.pool.transaction(async (connection) => {
            await connection.query(
                sql.unsafe`SELECT pg_advisory_xact_lock_shared(hashtext('catalog-load'))`,
            );
            return work(new ReferenceTransaction(connection));
        });
    }
}
