import {
    FORMAT_GROUP_CODES,
    type FormatGroup,
} from '../../price-policy-rag/domain/search/format-groups';
import { CatalogEditValidationError, CatalogEntityInUseError } from './errors';

export const DICTIONARY_CODE_MAX_LENGTH = 64;

export const DICTIONARY_KINDS = [
    'program_level',
    'study_format',
    'admission_base',
    'course_kind',
] as const;
export type DictionaryKind = (typeof DICTIONARY_KINDS)[number];

/** Код значения справочника: обрезка, непустой, не длиннее 64. */
export class DictionaryCode {
    private constructor(readonly value: string) {}

    static of(raw: string): DictionaryCode {
        const value = raw.trim();
        if (value === '') {
            throw new CatalogEditValidationError({ code: 'код: не может быть пустым' });
        }
        if (value.length > DICTIONARY_CODE_MAX_LENGTH) {
            throw new CatalogEditValidationError({
                code: `код: не длиннее ${String(DICTIONARY_CODE_MAX_LENGTH)} символов`,
            });
        }
        return new DictionaryCode(value);
    }

    equals(other: DictionaryCode): boolean {
        return this.value === other.value;
    }
}

/** Набор групп формы обучения: только из четырёх допустимых, без повторов. */
export class FormatGroupSet {
    private constructor(readonly groups: readonly FormatGroup[]) {}

    static of(raw: readonly string[]): FormatGroupSet {
        const allowed: readonly string[] = FORMAT_GROUP_CODES;
        if (!raw.every((g) => allowed.includes(g))) {
            throw new CatalogEditValidationError({
                groups: `группы: допустимы только ${FORMAT_GROUP_CODES.join(', ')}`,
            });
        }
        if (new Set(raw).size !== raw.length) {
            throw new CatalogEditValidationError({
                groups: 'группы: значения не должны повторяться',
            });
        }
        return new FormatGroupSet(raw as readonly FormatGroup[]);
    }
}

export interface DictionaryEntry {
    readonly id: number;
    readonly code: string;
    readonly name: string;
    readonly sortOrder: number;
    readonly groups?: readonly FormatGroup[];
}

export interface DictionaryEntryInput {
    readonly code: string;
    readonly name: string;
    readonly sortOrder: number;
    readonly groups?: readonly string[];
}

export interface ValidDictionaryEntry {
    readonly code: DictionaryCode;
    readonly name: string;
    readonly sortOrder: number;
    readonly groups: FormatGroupSet | null;
}

export function validateDictionaryEntry(
    kind: DictionaryKind,
    input: DictionaryEntryInput,
): ValidDictionaryEntry {
    const errors: Record<string, string> = {};
    const collect = <T>(work: () => T): T | null => {
        try {
            return work();
        } catch (e) {
            if (e instanceof CatalogEditValidationError) {
                Object.assign(errors, e.fieldErrors);
                return null;
            }
            throw e;
        }
    };
    const code = collect(() => DictionaryCode.of(input.code));
    const name = input.name.trim();
    if (name === '') {
        errors.name = 'название: не может быть пустым';
    }
    if (!Number.isInteger(input.sortOrder)) {
        errors.sortOrder = 'порядок: целое число';
    }
    let groups: FormatGroupSet | null = null;
    if (input.groups !== undefined) {
        if (kind !== 'study_format') {
            errors.groups = 'группы: только у форм обучения';
        } else {
            groups = collect(() => FormatGroupSet.of(input.groups ?? []));
        }
    }
    if (Object.keys(errors).length > 0 || code === null) {
        throw new CatalogEditValidationError(errors);
    }
    return { code, name, sortOrder: input.sortOrder, groups };
}

/** Удаление значения справочника только без ссылок. */
export function assertDictionaryEntryDeletable(usage: number): void {
    if (usage > 0) {
        throw new CatalogEntityInUseError('значение справочника', usage);
    }
}

/** Названия и порядок попадают в описания поиска: смена любого требует пересборки (D13). */
export function needsRebuild(
    before: Pick<DictionaryEntry, 'name' | 'sortOrder'>,
    after: Pick<DictionaryEntry, 'name' | 'sortOrder'>,
): boolean {
    return before.name !== after.name || before.sortOrder !== after.sortOrder;
}
