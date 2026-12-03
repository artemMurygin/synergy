import { sql, type DatabasePool, type DatabaseTransactionConnection } from 'slonik';
import { z } from 'zod';
import {
    CATALOG_TABLE_NAMES,
    type CatalogPlan,
    type CatalogTableName,
    type TableCounts,
} from '../../domain/catalog-plan';
import { CatalogHasManualEditsError, CatalogNotEmptyError } from '../../domain/errors';
import {
    CatalogStorePort,
    type DocumentToEmbed,
    type EmbeddingToSave,
    type WritePlanOptions,
    type WritePlanResult,
} from '../../domain/ports/catalog-store.port';

const BATCH_SIZE = 1000;
const RECORD_MARK_TYPES = ['program', 'course', 'organisation', 'qualification_project'] as const;

type Cell = string | number | boolean | null;

const countRow = z.object({ n: z.coerce.number().int() });
const dictionaryRow = z.object({ id: z.number().int(), code: z.string() });
const oldEmbeddingRow = z.object({
    content_hash: z.string(),
    embedding_model: z.string(),
    embedding: z.string(),
});
const documentRow = z.object({
    owner_type: z.enum(['program', 'course']),
    owner_id: z.string(),
    summary: z.string(),
    content_hash: z.string(),
});

type DictionaryTable = 'program_levels' | 'study_formats' | 'admission_bases' | 'course_kinds';
type DictionaryIds = ReadonlyMap<string, number>;

function vectorLiteral(vector: readonly number[]): string {
    return `[${vector.join(',')}]`;
}

function chunk<T>(items: readonly T[], size: number): T[][] {
    const result: T[][] = [];
    for (let i = 0; i < items.length; i += size) result.push(items.slice(i, i + size));
    return result;
}

/** Slonik-хранилище каталога: запись плана одной транзакцией (D9) и эмбеддинги. */
export class CatalogStore extends CatalogStorePort {
    constructor(private readonly pool: DatabasePool) {
        super();
    }

    /** Отметки правок записей, организаций и проектов; справочные не считаются. Таблицы может не быть. */
    private async guardManualEdits(
        tx: DatabaseTransactionConnection,
        overwriteEdits: boolean,
    ): Promise<void> {
        const exists = await tx.maybeOne(
            sql.type(
                z.object({ reg: z.string().nullable() }),
            )`SELECT to_regclass('catalog_editor_marks')::text AS reg`,
        );
        if (exists === null || exists.reg === null) return;
        // Правки редактора не должны проскочить между проверкой и TRUNCATE.
        await tx.query(sql.unsafe`LOCK TABLE catalog_editor_marks IN EXCLUSIVE MODE`);
        const { n: rawCount } = await tx.one(
            sql.type(
                countRow,
            )`SELECT count(*) AS n FROM catalog_editor_marks WHERE entity_type = ANY(${sql.array([...RECORD_MARK_TYPES], 'text')})`,
        );
        const n = Number(rawCount);
        if (n === 0) return;
        if (!overwriteEdits) throw new CatalogHasManualEditsError(n);
        await tx.query(
            sql.unsafe`DELETE FROM catalog_editor_marks WHERE entity_type = ANY(${sql.array([...RECORD_MARK_TYPES], 'text')})`,
        );
    }

    async writePlan(plan: CatalogPlan, options: WritePlanOptions): Promise<WritePlanResult> {
        return this.pool.transaction(async (tx) => {
            await tx.query(sql.unsafe`SELECT pg_advisory_xact_lock(hashtext('catalog-load'))`);
            const counts = await this.countIn(tx);
            let carried: z.infer<typeof oldEmbeddingRow>[] = [];
            if (options.replace) {
                await this.guardManualEdits(tx, options.overwriteEdits);
                carried = await this.readEmbeddings(tx, options.embeddingModel);
                await tx.query(
                    sql.unsafe`TRUNCATE ${sql.join(
                        CATALOG_TABLE_NAMES.map((name) => sql.identifier([name])),
                        sql.fragment`, `,
                    )}`,
                );
            } else if (Object.values(counts).some((n) => n > 0)) {
                throw new CatalogNotEmptyError(counts);
            }

            const levels = await this.dictionary(tx, 'program_levels');
            const formats = await this.dictionary(tx, 'study_formats');
            const bases = await this.dictionary(tx, 'admission_bases');
            const kinds = await this.dictionary(tx, 'course_kinds');
            const resolve = (
                table: DictionaryTable,
                ids: DictionaryIds,
                code: string | null,
            ): number | null => {
                if (code === null) return null;
                const id = ids.get(code);
                if (id === undefined) {
                    throw new Error(
                        `seed справочника ${table} не совпадает с кодом загрузчика: ${code}`,
                    );
                }
                return id;
            };

            const written: Record<CatalogTableName, number> = {
                organisation: 0,
                qualification_project: 0,
                program_info: 0,
                programs: 0,
                program_offers: 0,
                offer_prices: 0,
                program_exams: 0,
                course_info: 0,
                courses: 0,
                course_offers: 0,
                course_prices: 0,
                search_documents: 0,
            };
            const insert = async (
                table: CatalogTableName,
                columns: readonly (readonly [string, string])[],
                rows: readonly (readonly Cell[])[],
            ): Promise<void> => {
                for (const batch of chunk(rows, BATCH_SIZE)) {
                    await tx.query(sql.unsafe`
                        INSERT INTO ${sql.identifier([table])}
                            (${sql.join(
                                columns.map(([name]) => sql.identifier([name])),
                                sql.fragment`, `,
                            )})
                        SELECT * FROM ${sql.unnest(
                            batch,
                            columns.map(([, type]) => type),
                        )}
                            AS t (${sql.join(
                                columns.map(([name]) => sql.identifier([name])),
                                sql.fragment`, `,
                            )})`);
                }
                written[table] = rows.length;
            };

            await insert(
                'organisation',
                [
                    ['id', 'uuid'],
                    ['name', 'text'],
                    ['notes', 'text'],
                ],
                plan.organisations.map((r) => [r.id, r.name, r.notes]),
            );
            await insert(
                'qualification_project',
                [
                    ['id', 'uuid'],
                    ['faculty', 'text'],
                    ['name', 'text'],
                    ['intro_speech', 'text'],
                    ['price', 'numeric'],
                    ['payment_options', 'text'],
                    ['duration', 'text'],
                    ['presentation', 'text'],
                    ['curriculum', 'text'],
                    ['brief', 'text'],
                    ['notes', 'text'],
                ],
                plan.qualificationProjects.map((r) => [
                    r.id,
                    r.faculty,
                    r.name,
                    r.introSpeech,
                    r.price,
                    r.paymentOptions,
                    r.duration,
                    r.presentation,
                    r.curriculum,
                    r.brief,
                    r.notes,
                ]),
            );
            await insert(
                'program_info',
                [
                    ['id', 'uuid'],
                    ['about', 'text'],
                    ['teachers', 'text'],
                    ['disciplines', 'text'],
                    ['practice', 'text'],
                    ['careers', 'text'],
                    ['alumni', 'text'],
                    ['study_process', 'text'],
                    ['graduation', 'text'],
                    ['teaching_career', 'text'],
                    ['advantages', 'text'],
                    ['extra', 'text'],
                    ['facilities', 'text'],
                    ['freshman_kit', 'text'],
                    ['academic_degree', 'text'],
                    ['goals', 'text'],
                ],
                plan.programInfos.map((r) => [
                    r.id,
                    r.about,
                    r.teachers,
                    r.disciplines,
                    r.practice,
                    r.careers,
                    r.alumni,
                    r.studyProcess,
                    r.graduation,
                    r.teachingCareer,
                    r.advantages,
                    r.extra,
                    r.facilities,
                    r.freshmanKit,
                    r.academicDegree,
                    r.goals,
                ]),
            );
            await insert(
                'programs',
                [
                    ['id', 'uuid'],
                    ['source_id', 'text'],
                    ['organization_id', 'uuid'],
                    ['program_level_id', 'int2'],
                    ['has_government_support', 'bool'],
                    ['specialization', 'text'],
                    ['direction', 'text'],
                    ['profile', 'text'],
                    ['faculty', 'text'],
                    ['direction_code', 'text'],
                    ['qualification_diploma', 'text'],
                    ['qualification_project_id', 'uuid'],
                    ['product_presentation', 'text'],
                    ['curriculum', 'text'],
                    ['program_info_id', 'uuid'],
                    ['notes', 'text'],
                ],
                plan.programs.map((r) => [
                    r.id,
                    r.sourceId,
                    r.organisationId,
                    resolve('program_levels', levels, r.levelCode),
                    r.hasGovernmentSupport,
                    r.specialization,
                    r.direction,
                    r.profile,
                    r.faculty,
                    r.directionCode,
                    r.qualificationDiploma,
                    r.qualificationProjectId,
                    r.productPresentation,
                    r.curriculum,
                    r.programInfoId,
                    r.notes,
                ]),
            );
            await insert(
                'program_offers',
                [
                    ['id', 'uuid'],
                    ['program_id', 'uuid'],
                    ['study_format_id', 'int2'],
                    ['admission_base_id', 'int2'],
                    ['duration', 'text'],
                    ['notes', 'text'],
                ],
                plan.programOffers.map((r) => [
                    r.id,
                    r.programId,
                    resolve('study_formats', formats, r.studyFormatCode),
                    resolve('admission_bases', bases, r.admissionBaseCode),
                    r.duration,
                    r.notes,
                ]),
            );
            await insert(
                'offer_prices',
                [
                    ['id', 'uuid'],
                    ['offer_id', 'uuid'],
                    ['period', 'text'],
                    ['kind', 'text'],
                    ['amount', 'numeric'],
                ],
                plan.offerPrices.map((r) => [r.id, r.offerId, r.period, r.kind, r.amount]),
            );
            await insert(
                'program_exams',
                [
                    ['id', 'uuid'],
                    ['program_id', 'uuid'],
                    ['admission_base_id', 'int2'],
                    ['kind', 'text'],
                    ['text', 'text'],
                ],
                plan.programExams.map((r) => [
                    r.id,
                    r.programId,
                    resolve('admission_bases', bases, r.admissionBaseCode),
                    r.kind,
                    r.text,
                ]),
            );
            await insert(
                'course_info',
                [
                    ['id', 'uuid'],
                    ['about', 'text'],
                    ['advantages', 'text'],
                    ['study_process', 'text'],
                    ['disciplines', 'text'],
                    ['audience', 'text'],
                    ['practice', 'text'],
                    ['teachers', 'text'],
                    ['goals', 'text'],
                    ['alumni', 'text'],
                    ['admission_documents', 'text'],
                    ['faq', 'text'],
                ],
                plan.courseInfos.map((r) => [
                    r.id,
                    r.about,
                    r.advantages,
                    r.studyProcess,
                    r.disciplines,
                    r.audience,
                    r.practice,
                    r.teachers,
                    r.goals,
                    r.alumni,
                    r.admissionDocuments,
                    r.faq,
                ]),
            );
            await insert(
                'courses',
                [
                    ['id', 'uuid'],
                    ['source_id', 'text'],
                    ['organization_id', 'uuid'],
                    ['course_kind_id', 'int2'],
                    ['name', 'text'],
                    ['direction', 'text'],
                    ['document', 'text'],
                    ['curriculum', 'text'],
                    ['product_presentation', 'text'],
                    ['course_info_id', 'uuid'],
                    ['notes', 'text'],
                ],
                plan.courses.map((r) => [
                    r.id,
                    r.sourceIds[0] ?? null,
                    r.organisationId,
                    resolve('course_kinds', kinds, r.kindCode),
                    r.name,
                    r.direction,
                    r.document,
                    r.curriculum,
                    r.productPresentation,
                    r.courseInfoId,
                    r.notes,
                ]),
            );
            await insert(
                'course_offers',
                [
                    ['id', 'uuid'],
                    ['course_id', 'uuid'],
                    ['tariff', 'text'],
                    ['study_format_id', 'int2'],
                    ['duration', 'text'],
                    ['hours', 'int4'],
                    ['notes', 'text'],
                ],
                plan.courseOffers.map((r) => [
                    r.id,
                    r.courseId,
                    r.tariff,
                    resolve('study_formats', formats, r.studyFormatCode),
                    r.duration,
                    r.hours,
                    r.notes,
                ]),
            );
            await insert(
                'course_prices',
                [
                    ['id', 'uuid'],
                    ['course_offer_id', 'uuid'],
                    ['kind', 'text'],
                    ['amount', 'numeric'],
                ],
                plan.coursePrices.map((r) => [r.id, r.courseOfferId, r.kind, r.amount]),
            );
            await insert(
                'search_documents',
                [
                    ['owner_type', 'text'],
                    ['owner_id', 'uuid'],
                    ['summary', 'text'],
                    ['content_hash', 'text'],
                ],
                plan.searchDocuments.map((r) => [r.ownerType, r.ownerId, r.summary, r.contentHash]),
            );

            const reusedEmbeddings = await this.carryEmbeddings(
                tx,
                carried,
                options.embeddingModel,
            );
            return { written, reusedEmbeddings };
        });
    }

    async countCatalogRows(): Promise<TableCounts> {
        return this.pool.connect((connection) => this.countIn(connection));
    }

    async findDocumentsWithoutEmbedding(model: string): Promise<DocumentToEmbed[]> {
        const rows = await this.pool.any(sql.unsafe`
            SELECT owner_type, owner_id, summary, content_hash FROM search_documents
            WHERE embedding IS NULL OR embedding_model IS DISTINCT FROM ${model}
            ORDER BY owner_type, owner_id`);
        return rows.map((raw) => {
            const row = documentRow.parse(raw);
            return {
                ownerType: row.owner_type,
                ownerId: row.owner_id,
                summary: row.summary,
                contentHash: row.content_hash,
            };
        });
    }

    async saveEmbeddings(model: string, items: readonly EmbeddingToSave[]): Promise<number> {
        if (items.length === 0) return 0;
        return this.pool.transaction(async (tx) => {
            let updated = 0;
            for (const batch of chunk(items, BATCH_SIZE)) {
                const result = await tx.query(sql.unsafe`
                    UPDATE search_documents s
                    SET embedding = v.embedding::vector, embedding_model = ${model}, updated_at = now()
                    FROM ${sql.unnest(
                        batch.map((i) => [
                            i.ownerType,
                            i.ownerId,
                            i.contentHash,
                            vectorLiteral(i.vector),
                        ]),
                        ['text', 'uuid', 'text', 'text'],
                    )} AS v (owner_type, owner_id, content_hash, embedding)
                    WHERE s.owner_type = v.owner_type AND s.owner_id = v.owner_id
                        AND s.content_hash = v.content_hash`);
                updated += result.rowCount;
            }
            return updated;
        });
    }

    private async countIn(
        connection: Pick<DatabaseTransactionConnection, 'one'>,
    ): Promise<TableCounts> {
        const entries: [CatalogTableName, number][] = [];
        for (const table of CATALOG_TABLE_NAMES) {
            const row = await connection.one(
                sql.unsafe`SELECT count(*) AS n FROM ${sql.identifier([table])}`,
            );
            entries.push([table, countRow.parse(row).n]);
        }
        return {
            organisation: pick(entries, 'organisation'),
            qualification_project: pick(entries, 'qualification_project'),
            program_info: pick(entries, 'program_info'),
            programs: pick(entries, 'programs'),
            program_offers: pick(entries, 'program_offers'),
            offer_prices: pick(entries, 'offer_prices'),
            program_exams: pick(entries, 'program_exams'),
            course_info: pick(entries, 'course_info'),
            courses: pick(entries, 'courses'),
            course_offers: pick(entries, 'course_offers'),
            course_prices: pick(entries, 'course_prices'),
            search_documents: pick(entries, 'search_documents'),
        };
    }

    private async readEmbeddings(
        tx: DatabaseTransactionConnection,
        model: string,
    ): Promise<z.infer<typeof oldEmbeddingRow>[]> {
        const rows = await tx.any(sql.unsafe`
            SELECT content_hash, embedding_model, embedding::text AS embedding
            FROM search_documents
            WHERE embedding IS NOT NULL AND embedding_model = ${model}`);
        return rows.map((row) => oldEmbeddingRow.parse(row));
    }

    private async carryEmbeddings(
        tx: DatabaseTransactionConnection,
        carried: readonly z.infer<typeof oldEmbeddingRow>[],
        model: string,
    ): Promise<number> {
        const byHash = new Map<string, string>();
        for (const row of carried) {
            if (row.embedding_model === model) byHash.set(row.content_hash, row.embedding);
        }
        let reused = 0;
        for (const batch of chunk([...byHash], BATCH_SIZE)) {
            const result = await tx.query(sql.unsafe`
                UPDATE search_documents s
                SET embedding = v.embedding::vector, embedding_model = ${model}
                FROM ${sql.unnest(batch, ['text', 'text'])} AS v (content_hash, embedding)
                WHERE s.content_hash = v.content_hash`);
            reused += result.rowCount;
        }
        return reused;
    }

    private async dictionary(
        tx: DatabaseTransactionConnection,
        table: DictionaryTable,
    ): Promise<DictionaryIds> {
        const rows = await tx.any(sql.unsafe`SELECT id, code FROM ${sql.identifier([table])}`);
        const ids = new Map<string, number>();
        for (const raw of rows) {
            const row = dictionaryRow.parse(raw);
            ids.set(row.code, row.id);
        }
        return ids;
    }
}

function pick(
    entries: readonly (readonly [CatalogTableName, number])[],
    name: CatalogTableName,
): number {
    return entries.find(([table]) => table === name)?.[1] ?? 0;
}
