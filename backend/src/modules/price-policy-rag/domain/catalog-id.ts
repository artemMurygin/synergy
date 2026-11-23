import type { DetailsEntity } from './details/details-sections';

export class CatalogIdFormatError extends Error {
    constructor(readonly raw: string) {
        super(
            `Неверный идентификатор ${JSON.stringify(raw)}: ожидается ПРГ-NNNN для программы или КРС-NNNN для курса`,
        );
        this.name = 'CatalogIdFormatError';
    }
}

/** Внешний идентификатор записи каталога; тип определяется префиксом. */
export interface CatalogId {
    readonly sourceId: string;
    readonly entity: DetailsEntity;
}

const ID_PATTERN = /^(ПРГ|КРС)-\d{4,}$/;

export function parseCatalogId(raw: string): CatalogId {
    const sourceId = raw.trim();
    const match = ID_PATTERN.exec(sourceId);
    if (!match) throw new CatalogIdFormatError(raw);
    return { sourceId, entity: match[1] === 'ПРГ' ? 'program' : 'course' };
}
