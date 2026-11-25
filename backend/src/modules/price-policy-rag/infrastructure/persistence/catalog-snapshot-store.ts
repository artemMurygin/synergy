import { sql, type DatabasePool, type DatabaseTransactionConnection } from 'slonik';
import { z } from 'zod';
import {
    CATALOG_TABLE_NAMES,
    type CatalogTableName,
    type TableCounts,
} from '../../domain/catalog-plan';
import {
    CATALOG_DICTIONARY_TABLES,
    CATALOG_SNAPSHOT_FORMAT,
    CATALOG_SNAPSHOT_VERSION,
    catalogSnapshotSchema,
    countSnapshotRows,
    remapSnapshotDictionaryIds,
    type CatalogDictionaryEntry,
    type CatalogDictionaryTable,
    type CatalogSnapshot,
    type CatalogSnapshotRow,
} from '../../domain/catalog-snapshot';
import {
    CatalogSnapshotStorePort,
    type ExportSnapshotOptions,
} from '../../domain/ports/catalog-snapshot-store.port';

const SEED_LOCK_KEY = 727275;
const INSERT_BATCH_ROWS = 250;
const GENERATED_COLUMNS = ['search_tsv'];
const EMBEDDING_COLUMNS = ['embedding', 'embedding_model'];

const dictionaryRowSchema = z.object({ id: z.number().int(), code: z.string() });
const rowJsonSchema = z.object({ row_json: z.string() });
const snapshotRowSchema = z.record(z.string(), z.unknown());
const columnRowSchema = z.object({ column_name: z.string() });
const hasRowsSchema = z.object({ has_rows: z.boolean() });

type Connection = Pick<DatabaseTransactionConnection, 'any' | 'one' | 'query'>;

function chunk<T>(rows: readonly T[], size: number): T[][] {
    const batches: T[][] = [];
    for (let i = 0; i < rows.length; i += size) batches.push(rows.slice(i, i + size));
    return batches;
}

function orderColumns(table: CatalogTableName): readonly string[] {
    return table === 'search_documents' ? ['owner_type', 'owner_id'] : ['id'];
}

/** Снимок таблиц каталога через Slonik: строки как JSON, вставка через jsonb_populate_recordset. */
export class CatalogSnapshotStore extends CatalogSnapshotStorePort {
    constructor(private readonly pool: DatabasePool) {
        super();
    }

    async isCatalogEmpty(): Promise<boolean> {
        return this.pool.connect(async (connection) => this.isEmptyIn(connection));
    }

    async exportSnapshot(options: ExportSnapshotOptions): Promise<CatalogSnapshot> {
        return this.pool.transaction(async (tx) => {
            await tx.query(sql.unsafe`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`);
            const dictionaries: Record<CatalogDictionaryTable, CatalogDictionaryEntry[]> = {
                program_levels: [],
                study_formats: [],
                admission_bases: [],
                course_kinds: [],
            };
            for (const dictionary of CATALOG_DICTIONARY_TABLES) {
                dictionaries[dictionary] = await this.readDictionary(tx, dictionary);
            }
            const excluded = options.includeEmbeddings
                ? GENERATED_COLUMNS
                : [...GENERATED_COLUMNS, ...EMBEDDING_COLUMNS];
            const tables: Record<CatalogTableName, CatalogSnapshotRow[]> = {
                organisation: [],
                qualification_project: [],
                program_info: [],
                programs: [],
                program_offers: [],
                offer_prices: [],
                program_exams: [],
                course_info: [],
                courses: [],
                course_offers: [],
                course_prices: [],
                search_documents: [],
            };
            for (const table of CATALOG_TABLE_NAMES) {
                tables[table] = await this.readRows(tx, table, excluded);
            }
            return catalogSnapshotSchema.parse({
                format: CATALOG_SNAPSHOT_FORMAT,
                version: CATALOG_SNAPSHOT_VERSION,
                exportedAt: options.exportedAt.toISOString(),
                hasEmbeddings: options.includeEmbeddings,
                dictionaries,
                tables,
            });
        });
    }

    async importIntoEmptyCatalog(snapshot: CatalogSnapshot): Promise<TableCounts | null> {
        return this.pool.transaction(async (tx) => {
            await tx.query(sql.unsafe`SELECT pg_advisory_xact_lock(${SEED_LOCK_KEY})`);
            if (!(await this.isEmptyIn(tx))) return null;
            const remapped = remapSnapshotDictionaryIds(snapshot, {
                program_levels: await this.readDictionaryIds(tx, 'program_levels'),
                study_formats: await this.readDictionaryIds(tx, 'study_formats'),
                admission_bases: await this.readDictionaryIds(tx, 'admission_bases'),
                course_kinds: await this.readDictionaryIds(tx, 'course_kinds'),
            });
            for (const table of CATALOG_TABLE_NAMES) {
                await this.insertRows(tx, table, remapped.tables[table]);
            }
            return countSnapshotRows(remapped);
        });
    }

    private async isEmptyIn(connection: Connection): Promise<boolean> {
        for (const table of CATALOG_TABLE_NAMES) {
            const row = await connection.one(
                sql.unsafe`SELECT EXISTS (SELECT 1 FROM ${sql.identifier([table])}) AS has_rows`,
            );
            if (hasRowsSchema.parse(row).has_rows) return false;
        }
        return true;
    }

    private async readDictionary(
        connection: Connection,
        dictionary: CatalogDictionaryTable,
    ): Promise<CatalogDictionaryEntry[]> {
        const rows = await connection.any(
            sql.unsafe`SELECT id, code FROM ${sql.identifier([dictionary])} ORDER BY id`,
        );
        return rows.map((row) => dictionaryRowSchema.parse(row));
    }

    private async readDictionaryIds(
        connection: Connection,
        dictionary: CatalogDictionaryTable,
    ): Promise<ReadonlyMap<string, number>> {
        const entries = await this.readDictionary(connection, dictionary);
        return new Map(entries.map((entry) => [entry.code, entry.id]));
    }

    private async readRows(
        connection: Connection,
        table: CatalogTableName,
        excludedColumns: readonly string[],
    ): Promise<CatalogSnapshotRow[]> {
        const rows = await connection.any(sql.unsafe`
            SELECT (to_jsonb(t) - ${sql.array(excludedColumns, 'text')})::text AS row_json
            FROM ${sql.identifier([table])} t
            ORDER BY ${sql.join(
                orderColumns(table).map((column) => sql.identifier(['t', column])),
                sql.fragment`, `,
            )}`);
        return rows.map((row) => {
            const parsed: unknown = JSON.parse(rowJsonSchema.parse(row).row_json);
            return snapshotRowSchema.parse(parsed);
        });
    }

    private async insertableColumns(
        connection: Connection,
        table: CatalogTableName,
        rows: readonly CatalogSnapshotRow[],
    ): Promise<string[]> {
        const present = new Set(rows.flatMap((row) => Object.keys(row)));
        const columnRows = await connection.any(sql.unsafe`
            SELECT column_name FROM information_schema.columns
            WHERE table_schema = current_schema() AND table_name = ${table}
                AND is_generated = 'NEVER'
            ORDER BY ordinal_position`);
        return columnRows
            .map((row) => columnRowSchema.parse(row).column_name)
            .filter((column) => present.has(column));
    }

    private async insertRows(
        connection: Connection,
        table: CatalogTableName,
        rows: readonly CatalogSnapshotRow[],
    ): Promise<void> {
        if (rows.length === 0) return;
        const columns = await this.insertableColumns(connection, table, rows);
        const columnList = sql.join(
            columns.map((column) => sql.identifier([column])),
            sql.fragment`, `,
        );
        for (const batch of chunk(rows, INSERT_BATCH_ROWS)) {
            await connection.query(sql.unsafe`
                INSERT INTO ${sql.identifier([table])} (${columnList})
                SELECT ${columnList}
                FROM jsonb_populate_recordset(NULL::${sql.identifier([table])}, ${JSON.stringify(batch)}::jsonb)`);
        }
    }
}
