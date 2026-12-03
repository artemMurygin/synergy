import type { CommonQueryMethods, QuerySqlToken } from 'slonik';
import type { z } from 'zod';

/**
 * Разбор строк результата схемой: пул без интерцептора не проверяет и не приводит типы
 * (`count` приходит как bigint, `numeric` - строкой, время - числом), поэтому разбираем сами.
 */
export function parseRows<S extends z.ZodType>(schema: S, rows: readonly unknown[]): z.infer<S>[] {
    return rows.map((row) => schema.parse(row));
}

export function parseRow<S extends z.ZodType>(schema: S, row: unknown): z.infer<S> {
    return schema.parse(row);
}

export async function queryRows<S extends z.ZodType>(
    connection: CommonQueryMethods,
    schema: S,
    query: QuerySqlToken,
): Promise<z.infer<S>[]> {
    return parseRows(schema, await connection.any(query));
}

export async function queryOne<S extends z.ZodType>(
    connection: CommonQueryMethods,
    schema: S,
    query: QuerySqlToken,
): Promise<z.infer<S>> {
    return parseRow(schema, await connection.one(query));
}

export async function queryMaybe<S extends z.ZodType>(
    connection: CommonQueryMethods,
    schema: S,
    query: QuerySqlToken,
): Promise<z.infer<S> | null> {
    const row = await connection.maybeOne(query);
    return row === null ? null : parseRow(schema, row);
}
