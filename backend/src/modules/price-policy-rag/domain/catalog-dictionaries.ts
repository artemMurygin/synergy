import {
    ADMISSION_BASE_SEED_NAMES,
    CATALOG_DICTIONARY_CODES,
    COURSE_KIND_SEED_NAMES,
    PROGRAM_LEVEL_SEED_NAMES,
    STUDY_FORMAT_GROUPS_SEED,
    STUDY_FORMAT_SEED_NAMES,
} from './catalog-dictionary-seed';
import { FORMAT_GROUP_CODES, type FormatGroup } from './search/format-groups';

/** Значение справочника каталога. */
export interface DictionaryValue {
    readonly id: number;
    readonly code: string;
    readonly name: string;
    readonly sortOrder: number;
}

/** Форма обучения: значение справочника и группы фильтра format_group. */
export interface StudyFormatValue extends DictionaryValue {
    readonly groups: readonly FormatGroup[];
}

export type DictionaryKey = 'programLevels' | 'studyFormats' | 'admissionBases' | 'courseKinds';

export interface CatalogDictionariesInput {
    readonly programLevels: readonly DictionaryValue[];
    readonly studyFormats: readonly StudyFormatValue[];
    readonly admissionBases: readonly DictionaryValue[];
    readonly courseKinds: readonly DictionaryValue[];
}

/** Справочники каталога с производными: коды, названия и порядок по коду, группы форм. */
export interface CatalogDictionaries extends CatalogDictionariesInput {
    readonly codes: Readonly<Record<DictionaryKey, readonly string[]>>;
    readonly nameByCode: Readonly<Record<DictionaryKey, Readonly<Record<string, string>>>>;
    readonly orderByCode: Readonly<Record<DictionaryKey, Readonly<Record<string, number>>>>;
    /** Группа -> коды форм, в порядке справочника. */
    readonly formatGroups: Readonly<Record<FormatGroup, readonly string[]>>;
}

const KEYS: readonly DictionaryKey[] = [
    'programLevels',
    'studyFormats',
    'admissionBases',
    'courseKinds',
];

function bySortOrder<T extends DictionaryValue>(values: readonly T[]): T[] {
    return [...values].sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id);
}

export function createCatalogDictionaries(input: CatalogDictionariesInput): CatalogDictionaries {
    const sorted: CatalogDictionariesInput = {
        programLevels: bySortOrder(input.programLevels),
        studyFormats: bySortOrder(input.studyFormats),
        admissionBases: bySortOrder(input.admissionBases),
        courseKinds: bySortOrder(input.courseKinds),
    };
    const codes = {} as Record<DictionaryKey, readonly string[]>;
    const nameByCode = {} as Record<DictionaryKey, Record<string, string>>;
    const orderByCode = {} as Record<DictionaryKey, Record<string, number>>;
    for (const key of KEYS) {
        codes[key] = sorted[key].map((v) => v.code);
        nameByCode[key] = Object.fromEntries(sorted[key].map((v) => [v.code, v.name]));
        orderByCode[key] = Object.fromEntries(sorted[key].map((v) => [v.code, v.sortOrder]));
    }
    const formatGroups = Object.fromEntries(
        FORMAT_GROUP_CODES.map((group) => [
            group,
            sorted.studyFormats.filter((f) => f.groups.includes(group)).map((f) => f.code),
        ]),
    ) as Record<FormatGroup, string[]>;
    return { ...sorted, codes, nameByCode, orderByCode, formatGroups };
}

function fromSeed(
    codes: readonly string[],
    names: Readonly<Record<string, string>>,
): DictionaryValue[] {
    return codes.map((code, index) => ({
        id: index + 1,
        code,
        name: names[code] ?? code,
        sortOrder: index + 1,
    }));
}

/** Справочники из seed-констант: для `--dry-run` загрузчика и тестов без БД. */
export function catalogDictionariesFromSeed(): CatalogDictionaries {
    const studyFormats: StudyFormatValue[] = fromSeed(
        CATALOG_DICTIONARY_CODES.studyFormats,
        STUDY_FORMAT_SEED_NAMES,
    ).map((format) => ({
        ...format,
        groups: FORMAT_GROUP_CODES.filter((group) =>
            STUDY_FORMAT_GROUPS_SEED[group].includes(format.code),
        ),
    }));
    return createCatalogDictionaries({
        programLevels: fromSeed(CATALOG_DICTIONARY_CODES.programLevels, PROGRAM_LEVEL_SEED_NAMES),
        studyFormats,
        admissionBases: fromSeed(
            CATALOG_DICTIONARY_CODES.admissionBases,
            ADMISSION_BASE_SEED_NAMES,
        ),
        courseKinds: fromSeed(CATALOG_DICTIONARY_CODES.courseKinds, COURSE_KIND_SEED_NAMES),
    });
}
