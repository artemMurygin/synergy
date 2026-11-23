import type { SearchDocumentDraft } from './search-document';

export type CatalogWarningKind =
    | 'price'
    | 'level'
    | 'course_kind'
    | 'format'
    | 'direction_code'
    | 'offer_flag'
    | 'qualification_link'
    | 'untitled_program'
    | 'org_about'
    | 'unknown_column'
    | 'other';

/** Нераспознанное или спорное значение источника для отчёта. */
export interface CatalogWarning {
    readonly kind: CatalogWarningKind;
    readonly value: string;
    readonly sourceIds: readonly string[];
}

export type PriceKind = 'standard' | 'job_guarantee';
export type PricePeriod = 'first_year' | 'next_years';
export type CourseTariff = 'default' | 'basic' | 'optima' | 'premium';
export type CoursePriceKind = 'full' | 'installment' | 'lump_sum';

export interface OrganisationRow {
    readonly id: string;
    readonly name: string;
    readonly notes: string | null;
}

export interface QualificationProjectRow {
    readonly id: string;
    readonly faculty: string | null;
    readonly name: string;
    readonly introSpeech: string | null;
    readonly price: number | null;
    readonly paymentOptions: string | null;
    readonly duration: string | null;
    readonly presentation: string | null;
    readonly curriculum: string | null;
    readonly brief: string | null;
    readonly notes: string | null;
}

export interface ProgramInfoRow {
    readonly id: string;
    readonly about: string | null;
    readonly teachers: string | null;
    readonly disciplines: string | null;
    readonly practice: string | null;
    readonly careers: string | null;
    readonly alumni: string | null;
    readonly studyProcess: string | null;
    readonly graduation: string | null;
    readonly teachingCareer: string | null;
    readonly advantages: string | null;
    readonly extra: string | null;
    readonly facilities: string | null;
    readonly freshmanKit: string | null;
    readonly academicDegree: string | null;
    readonly goals: string | null;
}

export interface ProgramRow {
    readonly id: string;
    /** ID строки листа (ПРГ-NNNN): внешний `source_id` программы. */
    readonly sourceId: string;
    readonly organisationId: string | null;
    /** Код из program_levels. */
    readonly levelCode: string | null;
    readonly hasGovernmentSupport: boolean;
    readonly specialization: string | null;
    readonly direction: string | null;
    readonly profile: string | null;
    readonly faculty: string | null;
    readonly directionCode: string | null;
    readonly qualificationDiploma: string | null;
    readonly qualificationProjectId: string | null;
    readonly productPresentation: string | null;
    readonly curriculum: string | null;
    readonly programInfoId: string | null;
    readonly notes: string | null;
}

export interface ProgramOfferRow {
    readonly id: string;
    readonly programId: string;
    /** Код из study_formats. */
    readonly studyFormatCode: string;
    /** Код из admission_bases. */
    readonly admissionBaseCode: string | null;
    readonly duration: string | null;
    readonly notes: string | null;
}

export interface OfferPriceRow {
    readonly id: string;
    readonly offerId: string;
    readonly period: PricePeriod;
    readonly kind: PriceKind;
    readonly amount: number;
}

export type ProgramExamKind = 'required' | 'choice' | 'all' | 'audition';

/** Вступительное испытание программы: сырой текст источника по базе (или без базы) и виду. */
export interface ProgramExamRow {
    readonly id: string;
    readonly programId: string;
    /** Код из admission_bases; null — испытание не привязано к базе. */
    readonly admissionBaseCode: string | null;
    readonly kind: ProgramExamKind;
    readonly text: string;
}

export interface CourseInfoRow {
    readonly id: string;
    readonly about: string | null;
    readonly advantages: string | null;
    readonly studyProcess: string | null;
    readonly disciplines: string | null;
    readonly audience: string | null;
    readonly practice: string | null;
    readonly teachers: string | null;
    readonly goals: string | null;
    readonly alumni: string | null;
    readonly admissionDocuments: string | null;
    readonly faq: string | null;
}

export interface CourseRow {
    readonly id: string;
    /** ID строк листа (КРС-NNNN) всей группы склейки; `sourceIds[0]` — внешний `source_id` курса. */
    readonly sourceIds: readonly string[];
    readonly organisationId: string | null;
    /** Код из course_kinds. */
    readonly kindCode: string | null;
    readonly name: string;
    readonly direction: string | null;
    readonly document: string | null;
    readonly curriculum: string | null;
    readonly productPresentation: string | null;
    readonly courseInfoId: string | null;
    readonly notes: string | null;
}

export interface CourseOfferRow {
    readonly id: string;
    readonly courseId: string;
    readonly tariff: CourseTariff;
    /** Код из study_formats. */
    readonly studyFormatCode: string | null;
    readonly duration: string | null;
    readonly hours: number | null;
    readonly notes: string | null;
    /**
     * Только для отчёта: вариант отделён от варианта с теми же тарифом и формой из-за
     * расхождения значений — ID строк (КРС-NNNN), давших расходящиеся значения.
     */
    readonly duplicateSourceIds?: readonly string[];
}

export interface CoursePriceRow {
    readonly id: string;
    readonly courseOfferId: string;
    readonly kind: CoursePriceKind;
    readonly amount: number;
}

/** Весь план загрузки: строки всех таблиц с UUID, сгенерированными приложением. */
export interface CatalogPlan {
    readonly organisations: readonly OrganisationRow[];
    readonly qualificationProjects: readonly QualificationProjectRow[];
    readonly programInfos: readonly ProgramInfoRow[];
    readonly programs: readonly ProgramRow[];
    readonly programOffers: readonly ProgramOfferRow[];
    readonly offerPrices: readonly OfferPriceRow[];
    readonly programExams: readonly ProgramExamRow[];
    readonly courseInfos: readonly CourseInfoRow[];
    readonly courses: readonly CourseRow[];
    readonly courseOffers: readonly CourseOfferRow[];
    readonly coursePrices: readonly CoursePriceRow[];
    readonly searchDocuments: readonly SearchDocumentDraft[];
    readonly warnings: readonly CatalogWarning[];
}

/** Таблицы каталога в порядке FK (D9). */
export const CATALOG_TABLE_NAMES = [
    'organisation',
    'qualification_project',
    'program_info',
    'programs',
    'program_offers',
    'offer_prices',
    'program_exams',
    'course_info',
    'courses',
    'course_offers',
    'course_prices',
    'search_documents',
] as const;

export type CatalogTableName = (typeof CATALOG_TABLE_NAMES)[number];

export type TableCounts = Readonly<Record<CatalogTableName, number>>;

export type CatalogLoadMode = 'load' | 'dry-run' | 'replace' | 'embeddings-only';
