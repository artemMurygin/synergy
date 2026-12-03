import { sql, type CommonQueryMethods, type FragmentSqlToken } from 'slonik';
import { z } from 'zod';
import type { CatalogEditor } from '../../domain/catalog-editor';
import type { EntityMark, EntityType } from '../../domain/entity-mark';
import { RecordVersion } from '../../domain/record-version';
import { parseRow } from './row-parse';

/** Колонки отметки из `LEFT JOIN catalog_editor_marks` (нет строки - всё null, версия 1). */
export const markColumns = {
    mark_version: z.coerce.number().int().nullable(),
    mark_updated_at: z.coerce.date().nullable(),
    mark_updated_by: z.string().nullable(),
    mark_is_deleted: z.boolean().nullable(),
    updated_by_login: z.string().nullable(),
};

export interface MarkColumns {
    readonly mark_version: number | null;
    readonly mark_updated_at: Date | null;
    readonly mark_updated_by: string | null;
    readonly mark_is_deleted: boolean | null;
    readonly updated_by_login: string | null;
}

export function toEntityMark(
    entityType: EntityType,
    entityKey: string,
    row: MarkColumns,
): EntityMark {
    return {
        entityType,
        entityKey,
        version:
            row.mark_version === null
                ? RecordVersion.initial()
                : RecordVersion.of(row.mark_version),
        updatedAt: row.mark_updated_at,
        updatedBy: row.mark_updated_by,
        updatedByLogin: row.updated_by_login,
        isDeleted: row.mark_is_deleted ?? false,
    };
}

/** Фрагмент SELECT-списка отметки; алиас таблицы отметок `m`, автора `au`. */
export const MARK_SELECT = sql.fragment`
    m.version AS mark_version, m.updated_at AS mark_updated_at, m.updated_by::text AS mark_updated_by,
    m.is_deleted AS mark_is_deleted, au.login AS updated_by_login
`;

/** Фрагмент JOIN отметки по типу и ключу-выражению. */
export function markJoin(
    entityType: EntityType,
    keyExpression: FragmentSqlToken,
): FragmentSqlToken {
    return sql.fragment`
        LEFT JOIN catalog_editor_marks m ON m.entity_type = ${entityType} AND m.entity_key = ${keyExpression}
        LEFT JOIN auth_users au ON au.id = m.updated_by
    `;
}

const markRow = z.object(markColumns);

export async function readMark(
    connection: CommonQueryMethods,
    entityType: EntityType,
    entityKey: string,
): Promise<EntityMark> {
    const row = await connection.maybeOne(sql.unsafe`
        SELECT ${MARK_SELECT}
        FROM (SELECT 1) AS one
        ${markJoin(entityType, sql.fragment`${entityKey}`)}
    `);
    return toEntityMark(
        entityType,
        entityKey,
        row === null
            ? {
                  mark_version: null,
                  mark_updated_at: null,
                  mark_updated_by: null,
                  mark_is_deleted: null,
                  updated_by_login: null,
              }
            : parseRow(markRow, row),
    );
}

/**
 * Поднимает версию отметки (D5). Нет строки = версия 1: вставка допустима только при `expected` = 1
 * и даёт версию 2. Иначе обновление условно по версии. `false` - версия устарела, ничего не записано.
 */
export async function bumpEntityMark(
    connection: CommonQueryMethods,
    entityType: EntityType,
    entityKey: string,
    expected: RecordVersion,
    editor: CatalogEditor,
    at: Date,
    isDeleted = false,
): Promise<boolean> {
    const result =
        expected.value > 1
            ? await connection.maybeOne(sql.unsafe`
                UPDATE catalog_editor_marks
                SET version = version + 1, updated_at = ${sql.timestamp(at)},
                    updated_by = ${editor.userId}::uuid, is_deleted = ${isDeleted}
                WHERE entity_type = ${entityType} AND entity_key = ${entityKey}
                  AND version = ${expected.value}
                RETURNING version
            `)
            : await connection.maybeOne(sql.unsafe`
                INSERT INTO catalog_editor_marks (entity_type, entity_key, version, updated_at, updated_by, is_deleted)
                VALUES (${entityType}, ${entityKey}, 2, ${sql.timestamp(at)}, ${editor.userId}::uuid, ${isDeleted})
                ON CONFLICT (entity_type, entity_key) DO NOTHING
                RETURNING version
            `);
    return result !== null;
}
