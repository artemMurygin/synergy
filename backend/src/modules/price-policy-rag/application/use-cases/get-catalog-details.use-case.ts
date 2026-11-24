import { parseCatalogId, type CatalogId } from '../../domain/catalog-id';
import type { CatalogDetailsRecord, SectionValue } from '../../domain/details/catalog-details';
import { compactSection } from '../../domain/details/compact-section';
import {
    resolveDetailsSections,
    type DetailsEntity,
    type DetailsFields,
    type DetailsSection,
} from '../../domain/details/details-sections';
import { CatalogIdEntityMismatchError } from '../../domain/errors';
import {
    type CatalogDetailsQueryPort,
    type SectionGroup,
} from '../../domain/ports/catalog-details-query.port';

/** Значение раздела, по которому в каталоге нет данных. */
export const NO_DATA = 'нет данных';

export interface GetCatalogDetailsInput {
    readonly entity: DetailsEntity;
    readonly ids: readonly string[];
    readonly fields: DetailsFields;
}

export interface GetCatalogDetailsResult {
    /** В порядке `ids`; `id` записи - source_id. */
    readonly records: readonly CatalogDetailsRecord[];
    readonly notFound: readonly string[];
}

const SECTION_GROUP: Partial<Record<DetailsSection, SectionGroup>> = {
    overview: 'overview',
    prices: 'prices',
    exams: 'exams',
    qualification: 'qualification',
    documents: 'documents',
};

/** Раздел -> группа запроса; остальные разделы - текстовые. */
function groupOf(section: DetailsSection): SectionGroup {
    return SECTION_GROUP[section] ?? 'texts';
}

/** Детали записей каталога: один запрос на группу разделов для всех записей (D10). */
export class GetCatalogDetailsUseCase {
    constructor(private readonly details: CatalogDetailsQueryPort) {}

    async execute(input: GetCatalogDetailsInput): Promise<GetCatalogDetailsResult> {
        const { entity } = input;
        const { sections, omitEmpty } = resolveDetailsSections(
            entity,
            input.fields,
            // a repeated id is still one record: «all» must not be refused for it
            new Set(input.ids.map((raw) => parseCatalogId(raw).sourceId)).size,
        );

        const parsed: CatalogId[] = [];
        for (const raw of input.ids) {
            const id = parseCatalogId(raw);
            if (id.entity !== entity) throw new CatalogIdEntityMismatchError(id.sourceId, entity);
            if (!parsed.some((item) => item.sourceId === id.sourceId)) parsed.push(id);
        }

        const resolved = await this.details.resolveIds(entity, parsed);
        const notFound = parsed.filter((id) => !resolved.has(id.sourceId)).map((id) => id.sourceId);
        const found = parsed.flatMap((id) => {
            const internal = resolved.get(id.sourceId);
            return internal === undefined ? [] : [{ sourceId: id.sourceId, internal }];
        });
        if (found.length === 0) return { records: [], notFound };

        const internalIds = found.map((item) => item.internal);
        const groups = [...new Set(sections.map(groupOf))];
        const loaded = await this.details.loadSections(entity, internalIds, groups);

        const records = found.map((id): CatalogDetailsRecord => {
            const own = loaded.get(id.internal) ?? {};
            const result: Partial<Record<DetailsSection, SectionValue>> = {};
            for (const section of sections) {
                const value = compactSection(own[section]);
                if (value !== undefined) result[section] = value;
                else if (!omitEmpty) result[section] = NO_DATA;
            }
            return { entity, id: id.sourceId, sections: result };
        });
        return { records, notFound };
    }
}
