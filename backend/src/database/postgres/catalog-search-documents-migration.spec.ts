import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrate } from './migrator';

// Интеграционный тест: нужна PostgreSQL с установленными vector и pg_search. Админский URL задаётся через
// PROGRAMS_ETL_TEST_ADMIN_URL. Без него тест пропускается.
const adminUrl = process.env.PROGRAMS_ETL_TEST_ADMIN_URL;

function withDatabase(url: string, database: string): string {
    const parsed = new URL(url);
    parsed.pathname = `/${database}`;
    return parsed.toString();
}

function vec(values: number[]): string {
    return `[${values.join(',')}]`;
}

function basis(position: number): string {
    const values = new Array<number>(1536).fill(0);
    values[position] = 1;
    return vec(values);
}

describe.skipIf(adminUrl === undefined)('048_catalog_search_documents migration', () => {
    const dbName = `catalog_sd_mig_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
    let dbUrl: string;
    let client: Client;

    const insertDoc = async (
        ownerType: string,
        ownerId: string,
        summary: string,
        embedding: string | null = null,
        model: string | null = null,
    ): Promise<void> => {
        await client.query(
            `INSERT INTO search_documents (owner_type, owner_id, summary, content_hash, embedding, embedding_model)
             VALUES ($1, $2, $3, 'hash', $4, $5)`,
            [ownerType, ownerId, summary, embedding, model],
        );
    };

    beforeAll(async () => {
        const admin = new Client({ connectionString: adminUrl });
        await admin.connect();
        await admin.query(`CREATE DATABASE ${dbName}`);
        await admin.end();
        dbUrl = withDatabase(adminUrl ?? '', dbName);
        await migrate(dbUrl);
        client = new Client({ connectionString: dbUrl });
        await client.connect();
    }, 120_000);

    afterAll(async () => {
        await client.end();
        const admin = new Client({ connectionString: adminUrl });
        await admin.connect();
        await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
        await admin.end();
    });

    describe('search_documents', () => {
        it('rejects a duplicate (owner_type, owner_id) with 23505', async () => {
            const ownerId = randomUUID();
            await insertDoc('program', ownerId, 'Дизайн');
            await expect(insertDoc('program', ownerId, 'Другое')).rejects.toMatchObject({
                code: '23505',
            });
        });

        it('allows the same owner_id for different owner_type', async () => {
            const ownerId = randomUUID();
            await insertDoc('program', ownerId, 'Программа');
            await insertDoc('course', ownerId, 'Курс');
        });

        it('rejects owner_type faculty', async () => {
            await expect(insertDoc('faculty', randomUUID(), 'Текст')).rejects.toMatchObject({
                code: '23514',
            });
        });

        it('rejects an empty summary', async () => {
            await expect(insertDoc('program', randomUUID(), '   ')).rejects.toMatchObject({
                code: '23514',
            });
        });

        it('rejects embedding without embedding_model', async () => {
            await expect(
                insertDoc('program', randomUUID(), 'Текст', basis(0), null),
            ).rejects.toMatchObject({ code: '23514' });
        });

        it('saves a document without embedding and fills search_tsv', async () => {
            const ownerId = randomUUID();
            await insertDoc('course', ownerId, 'Курсы для дизайнеров интерьера');
            const { rows } = await client.query<{
                embedding: unknown;
                embedding_model: string | null;
                tsv: string;
                updated_at: Date;
            }>(
                `SELECT embedding, embedding_model, search_tsv::text AS tsv, updated_at
                 FROM search_documents WHERE owner_type = 'course' AND owner_id = $1`,
                [ownerId],
            );
            expect(rows[0].embedding).toBeNull();
            expect(rows[0].embedding_model).toBeNull();
            expect(rows[0].tsv).not.toBe('');
            expect(rows[0].updated_at).toBeInstanceOf(Date);
        });
    });

    describe('BM25 index', () => {
        it('exists with access method paradedb or bm25', async () => {
            const { rows } = await client.query<{ amname: string }>(
                `SELECT am.amname FROM pg_class c JOIN pg_am am ON am.oid = c.relam
                 WHERE c.relname = 'search_documents_bm25_idx'`,
            );
            expect(rows).toHaveLength(1);
            expect(['paradedb', 'bm25']).toContain(rows[0].amname);
        });

        it('finds a document with the word form "дизайнеры" by the query "дизайнер"', async () => {
            const ownerId = randomUUID();
            await insertDoc('program', ownerId, 'Подготовка дизайнеры интерьеров и графики');
            const { rows } = await client.query<{ owner_id: string }>(
                `SELECT owner_id FROM search_documents WHERE summary ||| 'дизайнер'`,
            );
            expect(rows.map((r: { owner_id: string }) => r.owner_id)).toContain(ownerId);
        });
    });

    describe('HNSW index', () => {
        it('is present in pg_indexes with USING hnsw', async () => {
            const { rows } = await client.query<{ indexdef: string }>(
                `SELECT indexdef FROM pg_indexes WHERE indexname = 'search_documents_embedding_hnsw_idx'`,
            );
            expect(rows).toHaveLength(1);
            expect(rows[0].indexdef).toContain('USING hnsw');
            expect(rows[0].indexdef).toContain('vector_cosine_ops');
        });

        it('rejects a vector of dimension 3', async () => {
            await expect(
                insertDoc('program', randomUUID(), 'Текст', vec([1, 2, 3]), 'm'),
            ).rejects.toThrow(/expected 1536 dimensions/);
        });

        it('returns the nearest of three documents by cosine distance', async () => {
            const ids = [randomUUID(), randomUUID(), randomUUID()];
            for (const [i, ownerId] of ids.entries()) {
                await insertDoc('course', ownerId, `Документ ${String(i)}`, basis(100 + i), 'm');
            }
            const { rows } = await client.query<{ owner_id: string }>(
                `SELECT owner_id FROM search_documents WHERE embedding IS NOT NULL AND owner_id = ANY($2::uuid[])
                 ORDER BY embedding <=> $1 LIMIT 1`,
                [basis(101), ids],
            );
            expect(rows[0].owner_id).toBe(ids[1]);
        });
    });
});
