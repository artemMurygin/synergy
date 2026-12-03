import { sql, type CommonQueryMethods } from 'slonik';
import { z } from 'zod';
import {
    createCatalogDictionaries,
    type CatalogDictionaries,
    type DictionaryKey,
    type DictionaryValue,
    type StudyFormatValue,
} from '../../domain/catalog-dictionaries';
import { CatalogDictionaryReaderPort } from '../../domain/ports/catalog-dictionary-reader.port';
import { FORMAT_GROUP_CODES } from '../../domain/search/format-groups';

const dictionaryRow = z.object({
    dictionary: z.enum(['programLevels', 'studyFormats', 'admissionBases', 'courseKinds']),
    id: z.coerce.number().int(),
    code: z.string(),
    name: z.string(),
    sort_order: z.coerce.number().int(),
    groups: z.array(z.enum(FORMAT_GROUP_CODES)),
});

/** Один запрос на четыре справочника; группы есть только у форм обучения. */
const READ_QUERY = sql.type(dictionaryRow)`
    SELECT 'programLevels' AS dictionary, id, code, name, sort_order, ARRAY[]::text[] AS groups
    FROM program_levels
    UNION ALL
    SELECT 'admissionBases', id, code, name, sort_order, ARRAY[]::text[] FROM admission_bases
    UNION ALL
    SELECT 'courseKinds', id, code, name, sort_order, ARRAY[]::text[] FROM course_kinds
    UNION ALL
    SELECT 'studyFormats', f.id, f.code, f.name, f.sort_order,
           COALESCE(
               (SELECT array_agg(g.group_code ORDER BY g.group_code)
                FROM study_format_groups g WHERE g.study_format_id = f.id),
               ARRAY[]::text[]
           )
    FROM study_formats f
`;

/** Справочники каталога без кеша через переданное соединение (в том числе транзакцию). */
export async function readCatalogDictionaries(
    connection: CommonQueryMethods,
): Promise<CatalogDictionaries> {
    const rows = await connection.any(READ_QUERY);
    const plain: Record<Exclude<DictionaryKey, 'studyFormats'>, DictionaryValue[]> = {
        programLevels: [],
        admissionBases: [],
        courseKinds: [],
    };
    const studyFormats: StudyFormatValue[] = [];
    for (const row of rows) {
        const value: DictionaryValue = {
            id: row.id,
            code: row.code,
            name: row.name,
            sortOrder: row.sort_order,
        };
        if (row.dictionary === 'studyFormats') {
            studyFormats.push({ ...value, groups: row.groups });
        } else {
            plain[row.dictionary].push(value);
        }
    }
    return createCatalogDictionaries({ ...plain, studyFormats });
}

/** Справочники каталога из БД с кешем в памяти (D12). Часы передаются параметром для тестов. */
export class CatalogDictionaryReader extends CatalogDictionaryReaderPort {
    private cached: { readonly value: CatalogDictionaries; readonly loadedAt: number } | null =
        null;

    constructor(
        private readonly connection: CommonQueryMethods,
        private readonly cacheTtlMs: number,
        private readonly now: () => number = Date.now,
    ) {
        super();
    }

    async read(): Promise<CatalogDictionaries> {
        const current = this.now();
        if (this.cached !== null && current - this.cached.loadedAt < this.cacheTtlMs) {
            return this.cached.value;
        }
        const value = await readCatalogDictionaries(this.connection);
        this.cached = { value, loadedAt: current };
        return value;
    }

    /**
     * Без кеша. Без аргумента читает через соединение читателя, с аргументом - через переданное
     * (транзакция загрузчика или редактора, `readCatalogDictionaries`).
     */
    readFresh(connection: CommonQueryMethods = this.connection): Promise<CatalogDictionaries> {
        return readCatalogDictionaries(connection);
    }
}
