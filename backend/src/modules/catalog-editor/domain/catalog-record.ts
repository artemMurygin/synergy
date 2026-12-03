import type {
    CoursePriceKind,
    CourseTariff,
    PriceKind,
    PricePeriod,
    ProgramExamKind,
} from '../../price-policy-rag/domain/catalog-plan';
import type { EntityMark } from './entity-mark';
import type { PriceAmount } from './price-amount';
import type { RecordVersion } from './record-version';

export type RecordKind = 'program' | 'course';

/** Разделы описания программы (поля `program_info`). */
export const PROGRAM_INFO_SECTIONS = [
    'about',
    'teachers',
    'disciplines',
    'practice',
    'careers',
    'alumni',
    'studyProcess',
    'graduation',
    'teachingCareer',
    'advantages',
    'extra',
    'facilities',
    'freshmanKit',
    'academicDegree',
    'goals',
] as const;

/** Разделы описания курса (поля `course_info`). */
export const COURSE_INFO_SECTIONS = [
    'about',
    'advantages',
    'studyProcess',
    'disciplines',
    'audience',
    'practice',
    'teachers',
    'goals',
    'alumni',
    'admissionDocuments',
    'faq',
] as const;

export const INFO_SECTION_MAX_LENGTH = 50_000;

export function infoSectionsOf(kind: RecordKind): readonly string[] {
    return kind === 'program' ? PROGRAM_INFO_SECTIONS : COURSE_INFO_SECTIONS;
}

export function emptyInfoSections(kind: RecordKind): Record<string, string | null> {
    return Object.fromEntries(infoSectionsOf(kind).map((section) => [section, null]));
}

/** Редактируемые поля программы; `level` — код из program_levels. */
export interface ProgramFields {
    readonly specialization: string | null;
    readonly direction: string | null;
    readonly profile: string | null;
    readonly faculty: string | null;
    readonly directionCode: string | null;
    readonly level: string | null;
    readonly governmentSupport: boolean;
    readonly organisationId: string | null;
    readonly qualificationDiploma: string | null;
    readonly presentation: string | null;
    readonly curriculum: string | null;
    readonly notes: string | null;
}

/** Редактируемые поля курса; `courseKind` — код из course_kinds. */
export interface CourseFields {
    readonly name: string;
    readonly direction: string | null;
    readonly courseKind: string | null;
    readonly organisationId: string | null;
    readonly document: string | null;
    readonly presentation: string | null;
    readonly curriculum: string | null;
    readonly notes: string | null;
}

export type CatalogRecordFields = ProgramFields | CourseFields;

/** Описание записи: `id` нет, пока описание не создано (создаётся при первом непустом разделе). */
export interface CatalogRecordInfo {
    readonly id: string;
    readonly sections: Readonly<Record<string, string | null>>;
}

export interface CatalogRecordPrice {
    readonly id: string;
    readonly kind: PriceKind | CoursePriceKind;
    /** Только у цены программы. */
    readonly period: PricePeriod | null;
    readonly amount: PriceAmount;
}

/** Вариант обучения. Программа: форма + основа; курс: тариф + форма. Коды из справочников. */
export interface CatalogRecordOffer {
    readonly id: string;
    readonly studyFormatCode: string | null;
    readonly admissionBaseCode: string | null;
    readonly tariff: CourseTariff | null;
    readonly duration: string | null;
    readonly hours: number | null;
    readonly notes: string | null;
    readonly prices: readonly CatalogRecordPrice[];
}

export interface CatalogRecordExam {
    readonly id: string;
    readonly admissionBaseCode: string | null;
    readonly kind: ProgramExamKind;
    readonly text: string;
}

/** Агрегат правки записи каталога: программа или курс со всеми детьми. */
export interface CatalogRecord {
    readonly ownerType: RecordKind;
    readonly ownerId: string;
    readonly sourceId: string;
    readonly version: RecordVersion;
    readonly fields: CatalogRecordFields;
    readonly info: CatalogRecordInfo | null;
    readonly offers: readonly CatalogRecordOffer[];
    readonly exams: readonly CatalogRecordExam[];
    readonly qualificationProjectId: string | null;
    readonly mark: EntityMark;
}

const SOURCE_ID_PREFIX: Readonly<Record<RecordKind, string>> = {
    program: 'ПРГ',
    course: 'КРС',
};

/** Следующий `source_id`: max+1 с минимум четырьмя цифрами; нет записей - 0001. */
export function nextSourceId(kind: RecordKind, maxSourceId: string | null): string {
    const prefix = SOURCE_ID_PREFIX[kind];
    let next = 1;
    if (maxSourceId !== null) {
        const match = new RegExp(`^${prefix}-(\\d+)$`).exec(maxSourceId);
        if (match?.[1] === undefined) {
            throw new Error(`source_id ${maxSourceId} не соответствует формату ${prefix}-NNNN`);
        }
        next = Number(match[1]) + 1;
    }
    return `${prefix}-${String(next).padStart(4, '0')}`;
}
