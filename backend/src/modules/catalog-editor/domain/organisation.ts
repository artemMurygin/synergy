import {
    CatalogEditDuplicateError,
    CatalogEditValidationError,
    CatalogEntityInUseError,
} from './errors';

export interface CatalogOrganisation {
    readonly id: string;
    readonly name: string;
}

/** Ключ сравнения уникальности: без регистра и пробелов по краям. */
export function organisationNameKey(name: string): string {
    return name.trim().toLowerCase();
}

/**
 * Проверяет название организации и возвращает его в нормализованном виде (trim).
 * `existing` - прочие организации; при переименовании `selfId` исключает её саму.
 */
export function validateOrganisation(
    input: { name: string },
    existing: readonly CatalogOrganisation[],
    selfId?: string,
): { name: string } {
    const name = input.name.trim();
    if (name === '') {
        throw new CatalogEditValidationError({ name: 'название: не может быть пустым' });
    }
    const key = organisationNameKey(name);
    if (existing.some((o) => o.id !== selfId && organisationNameKey(o.name) === key)) {
        throw new CatalogEditDuplicateError(`организация «${name}»`);
    }
    return { name };
}

/** Удаление запрещено, пока на организацию ссылаются программы или курсы. */
export function assertOrganisationDeletable(usage: number): void {
    if (usage > 0) {
        throw new CatalogEntityInUseError('организация', usage);
    }
}
