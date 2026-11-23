import { parseCatalogId, type CatalogId } from '../../domain/catalog-id';
import type { CatalogDetailsRecord, SectionValue } from '../../domain/details/catalog-details';
import {
    sectionsOf,
    type DetailsEntity,
    type DetailsSection,
} from '../../domain/details/details-sections';
import { CatalogIdEntityMismatchError, InvalidDetailsSectionError } from '../../domain/errors';
import {
    type CatalogDetailsQueryPort,
    type SectionGroup,
} from '../../domain/ports/catalog-details-query.port';

/** Значение раздела, по которому в каталоге нет данных. */
export const NO_DATA = 'нет данных';

export interface GetCatalogDetailsInput {
    readonly entity: DetailsEntity;
    readonly ids: readonly string[];
    readonly fields: readonly DetailsSection[];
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

function isEmpty(value: SectionValue | undefined): boolean {
    if (value === undefined || value === null) return true;
    if (typeof value === 'string') return value.trim() === '';
    if (Array.isArray(value)) return value.length === 0;
    return false;
}

/** Детали записей каталога: один запрос на группу разделов для всех записей (D10). */
export class GetCatalogDetailsUseCase {
    constructor(private readonly details: CatalogDetailsQueryPort) {}

    async execute(input: GetCatalogDetailsInput): Promise<GetCatalogDetailsResult> {
        const { entity } = input;
        const allowed = sectionsOf(entity);
        const invalid = input.fields.filter((field) => !allowed.includes(field));
        if (invalid.length > 0) throw new InvalidDetailsSectionError(entity, invalid, allowed);

        const parsed: CatalogId[] = [];
        for (const raw of input.ids) {
            const id = parseCatalogId(raw);
            if (id.entity !== entity) throw new CatalogIdEntityMismatchError(id.sourceId, entity);
            if (!parsed.some((item) => item.sourceId === id.sourceId)) parsed.push(id);
        }

        const sections: DetailsSection[] = ['overview'];
        for (const field of input.fields) if (!sections.includes(field)) sections.push(field);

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
                const value = own[section];
                result[section] = isEmpty(value) ? NO_DATA : value;
            }
            return { entity, id: id.sourceId, sections: result };
        });
        return { records, notFound };
    }
}
