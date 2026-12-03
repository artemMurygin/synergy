import {
    CatalogEditDuplicateError,
    CatalogEditValidationError,
    CatalogEntityInUseError,
} from './errors';
import { PriceAmount } from './price-amount';

export interface CatalogQualificationProject {
    readonly id: string;
    readonly faculty: string | null;
    readonly name: string;
}

export interface QualificationProjectInput {
    readonly faculty?: string | null;
    readonly name: string;
    readonly intro?: string | null;
    readonly price?: number | null;
    readonly paymentOptions?: string | null;
    readonly duration?: string | null;
    readonly presentation?: string | null;
    readonly curriculum?: string | null;
    readonly shortDescription?: string | null;
    readonly notes?: string | null;
}

export interface QualificationProjectFields {
    readonly faculty: string | null;
    readonly name: string;
    readonly intro: string | null;
    readonly price: PriceAmount | null;
    readonly paymentOptions: string | null;
    readonly duration: string | null;
    readonly presentation: string | null;
    readonly curriculum: string | null;
    readonly shortDescription: string | null;
    readonly notes: string | null;
}

const trimOrNull = (v: string | null | undefined): string | null => {
    const t = v?.trim();
    return t === undefined || t === '' ? null : t;
};

/** Ключ уникальности «факультет + название» (без регистра, trim; пустой факультет = null). */
export function qualificationProjectKey(faculty: string | null | undefined, name: string): string {
    return `${(trimOrNull(faculty) ?? '').toLowerCase()}\u0000${name.trim().toLowerCase()}`;
}

export function validateQualificationProject(
    input: QualificationProjectInput,
    existing: readonly CatalogQualificationProject[],
    selfId?: string,
): QualificationProjectFields {
    const errors: Record<string, string> = {};
    const name = input.name.trim();
    if (name === '') {
        errors.name = 'название: не может быть пустым';
    }
    let price: PriceAmount | null = null;
    if (input.price !== undefined && input.price !== null) {
        try {
            price = PriceAmount.of(input.price);
        } catch (e) {
            if (e instanceof CatalogEditValidationError) {
                errors.price = e.fieldErrors.amount;
            } else {
                throw e;
            }
        }
    }
    if (Object.keys(errors).length > 0) {
        throw new CatalogEditValidationError(errors);
    }
    const faculty = trimOrNull(input.faculty);
    const key = qualificationProjectKey(faculty, name);
    if (
        existing.some((p) => p.id !== selfId && qualificationProjectKey(p.faculty, p.name) === key)
    ) {
        throw new CatalogEditDuplicateError(
            `проект «${name}»${faculty === null ? '' : ` (${faculty})`}`,
        );
    }
    return {
        faculty,
        name,
        intro: trimOrNull(input.intro),
        price,
        paymentOptions: trimOrNull(input.paymentOptions),
        duration: trimOrNull(input.duration),
        presentation: trimOrNull(input.presentation),
        curriculum: trimOrNull(input.curriculum),
        shortDescription: trimOrNull(input.shortDescription),
        notes: trimOrNull(input.notes),
    };
}

/** Удаление только без программ, ссылающихся на проект. */
export function assertQualificationProjectDeletable(programsCount: number): void {
    if (programsCount > 0) {
        throw new CatalogEntityInUseError('проект «Квалификация»', programsCount);
    }
}
